//! Application de bureau Gitsune : fenêtre, plugins, état et commandes Tauri.
//! Le moteur Git est dans `crates/gitsune-core` ; ce crate ajoute les comptes, le
//! trousseau, les hébergeurs (API) et la surveillance des dépôts.

mod accounts;
mod ai;
mod applog;
mod assistant;
mod claude_cli;
mod commands;
mod credentials;
mod display;
mod entra;
mod github_login;
mod global_hooks;
mod jira;
mod jumplist;
mod kit;
mod links;
mod mcp_bridge;
mod programs;
mod providers;
mod repo_filter;
mod sarif;
mod scripts;
mod secrets;
mod ssh_keys;
mod terminal;
mod updater;
mod watch;
mod winauth;

use std::sync::Arc;

use gitsune_core::sources::{SourcesDirs, SourcesStore};
use gitsune_core::GitRuntime;
use tauri::Manager;
use tauri_plugin_window_state::StateFlags;

use accounts::AccountStore;
use commands::AppState;
use global_hooks::GlobalHooksStore;
use secrets::KeyringStore;
use watch::Watchers;

/// Identifiant de l'application (`tauri.conf.json`) : nom de son dossier de configuration.
const IDENTIFIER: &str = "io.github.mrbiggleux.gitsune";

/// Dossier de configuration, tel que Tauri le donne (`app_config_dir`), sans l'application :
/// `%APPDATA%` (Windows), `~/Library/Application Support` (macOS), `$XDG_CONFIG_HOME` ou
/// `~/.config` (Linux).
fn config_dir() -> Option<std::path::PathBuf> {
    let env = |name: &str| std::env::var_os(name).filter(|v| !v.is_empty());
    let base = if cfg!(windows) {
        env("APPDATA").map(std::path::PathBuf::from)
    } else if cfg!(target_os = "macos") {
        env("HOME").map(|h| std::path::Path::new(&h).join("Library/Application Support"))
    } else {
        env("XDG_CONFIG_HOME")
            .map(std::path::PathBuf::from)
            .or_else(|| env("HOME").map(|h| std::path::Path::new(&h).join(".config")))
    };
    base.map(|b| b.join(IDENTIFIER))
}

/// Serveur MCP (`gitsune --mcp`) : refuse s'il est désactivé (Réglages › IA), sinon répond
/// sur l'entrée et la sortie standard jusqu'à leur fermeture. Code de sortie.
pub fn run_mcp() -> i32 {
    let Some(config) = config_dir() else {
        eprintln!("Gitsune : dossier de configuration introuvable.");
        return 1;
    };
    if kit::ai_policy().disabled {
        eprintln!(
            "Le serveur MCP de Gitsune est coupé par la règle du poste ({}).",
            kit::AI_POLICY_VARIABLE
        );
        return 1;
    }
    if !gitsune_core::mcp::settings(&config.join("mcp.json")).enabled {
        eprintln!(
            "Le serveur MCP de Gitsune est désactivé : activez-le dans Gitsune, Réglages › IA › \
             Serveur MCP."
        );
        return 1;
    }
    let settings = gitsune_core::mcp::settings(&config.join("mcp.json"));
    let mut server = gitsune_core::mcp::Server::new(config.join("repositories.json"));
    if settings.write_tools {
        server = server.with_bridge(config.join(gitsune_core::mcp_bridge::FILE));
    }
    match server.serve(std::io::stdin().lock(), std::io::stdout().lock()) {
        Ok(()) => 0,
        Err(e) => {
            eprintln!("Gitsune (MCP) : {e}");
            1
        }
    }
}

/// Programme de saisie (`gitsune <question>` lancé par Git ou SSH) : la réponse de
/// l'opération en cours sur la sortie standard (vide hors d'une opération de Gitsune). Code
/// de sortie.
pub fn run_askpass(prompt: &str) -> i32 {
    match gitsune_core::external::askpass_client(prompt) {
        Some(answer) => {
            println!("{answer}");
            0
        }
        None => 1,
    }
}

pub fn run() {
    applog::install_panic_hook();
    // Windows : avant toute fenêtre, pour que la sienne ait la Jump List.
    jumplist::set_process_app_id();
    tauri::Builder::default()
        // En premier : un second lancement (lien ouvert alors que Gitsune tourne) est
        // renvoyé à cette instance, qui reçoit le lien par le plugin deep-link.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            links::show_main(app);
        }))
        .plugin(tauri_plugin_deep_link::init())
        // Fenêtre telle qu'on l'a laissée : taille, position, agrandie ou plein écran
        // (enregistrées à la fermeture, rétablies à la création de la fenêtre). Elle est
        // créée cachée (tauri.conf.json) et montrée dans `setup`, une fois replacée : sinon
        // elle apparaît d'abord à sa taille par défaut puis saute. La visibilité n'est pas
        // mémorisée : un état « cachée » enregistré ne doit jamais la laisser invisible.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() - StateFlags::VISIBLE)
                .build(),
        )
        .plugin(applog::plugin())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        // Mises à jour depuis les releases GitHub (`updater.rs`) : cherchées, téléchargées et
        // installées à la demande de l'interface, jamais d'elles-mêmes.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            log::info!("Gitsune {} démarré", app.package_info().version);
            // PATH du shell de connexion, lu en tâche de fond pour les hooks (node, python…).
            gitsune_core::user_env::warm();
            // Fenêtres créées (et replacées par window-state) avant `setup` : on la montre.
            links::show_main(app.handle());
            // Liens de clonage : celui du lancement, puis ceux reçus ensuite.
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                app.manage(links::PendingLinks::default());
                let handle = app.handle().clone();
                app.deep_link().on_open_url(move |event| {
                    links::push(&handle, event.urls().iter().map(|u| u.to_string()));
                });
                if let Ok(Some(urls)) = app.deep_link().get_current() {
                    links::push(app.handle(), urls.iter().map(|u| u.to_string()));
                }
            }
            app.manage(applog::FrontLimiter::default());
            app.manage(updater::UpdateState::default());
            let config = app.path().app_config_dir()?;
            let secrets: Arc<dyn secrets::SecretStore> = Arc::new(KeyringStore::new());
            let accounts = AccountStore::load(config.join("accounts.json"), secrets.clone());
            // Git et Git LFS embarqués (facultatifs, voir scripts/git-bundle.mjs).
            let bundled = app.path().resource_dir().ok().map(|d| d.join("git"));
            let global_hooks = GlobalHooksStore::load(config.join("global-hooks.json"));
            app.manage(ssh_keys::ImportedKeys::new(config.join("ssh-keys.json")));
            app.manage(jumplist::JumpListState::new(config.join("jump-list.json")));
            // macOS : menu du Dock (mêmes entrées que la Jump List de Windows).
            jumplist::install(app.handle());
            // Sources partagées : configuration à côté des autres réglages, copies locales
            // dans les données de l'application, skills déployées chez l'utilisateur.
            let home = app.path().home_dir()?;
            let sources = SourcesStore::load(SourcesDirs {
                config: config.clone(),
                cache: app.path().app_data_dir()?.join("sources"),
                claude_skills: home.join(".claude").join("skills"),
                copilot_skills: home.join(".copilot").join("skills"),
                agents_skills: home.join(".agents").join("skills"),
                prefer_copy: false,
            });
            // Pont des outils MCP d'écriture : écoute sur la boucle locale, publié seulement
            // quand le serveur et ses outils d'écriture sont activés (Réglages › IA).
            let mcp = gitsune_core::mcp::settings(&config.join("mcp.json"));
            let mcp_bridge = mcp_bridge::Bridge::start(
                app.handle().clone(),
                config.join(gitsune_core::mcp_bridge::FILE),
            )
            .inspect_err(|e| log::warn!("pont MCP non démarré : {e}"))
            .ok();
            if let Some(bridge) = &mcp_bridge {
                bridge.publish(mcp.enabled && mcp.write_tools && !kit::ai_policy().disabled);
            }
            app.manage(AppState {
                accounts: Arc::new(accounts),
                global_hooks,
                sources: Arc::new(sources),
                runtime: GitRuntime::new(bundled),
                http: providers::client(),
                registry: config.join("repositories.json"),
                mcp_settings: config.join("mcp.json"),
                watchers: Watchers::default(),
                rules_dir: config.join("workspaces"),
                common_rules: config.join("common.gitconfig"),
                ai: Arc::new(kit::ai(secrets)?),
                programs: Arc::new(programs::ProgramsStore::load(config.join("programs.json"))),
                mcp_bridge,
                assistant: assistant::Assistant::new(
                    app.path().app_data_dir()?.join("assistant"),
                    app.handle().clone(),
                    app.package_info().version.to_string(),
                ),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::default_clone_dir,
            links::take_links,
            links::set_link_handlers,
            jumplist::set_jump_list,
            links::read_clipboard,
            links::write_clipboard,
            commands::import_ssh_key,
            commands::forget_ssh_key,
            commands::delete_ssh_key,
            commands::open_terminal,
            commands::terminal_profiles,
            commands::repo_scripts,
            commands::run_package_script,
            commands::run_script_file,
            commands::set_custom_command,
            commands::delete_custom_command,
            commands::run_custom_command,
            commands::log_frontend,
            commands::log_dir,
            commands::open_repo,
            commands::init_repo,
            commands::trust_repository,
            commands::refs,
            commands::log,
            commands::commit_detail,
            commands::diff,
            commands::status,
            commands::watch,
            commands::unwatch,
            commands::stage,
            commands::unstage,
            commands::discard,
            commands::stage_hunk,
            commands::discard_hunk,
            commands::stage_lines,
            commands::blame,
            commands::tree_entries,
            commands::tree_files,
            commands::file_at,
            commands::worktrees,
            commands::my_work,
            commands::my_pull_requests,
            commands::add_worktree,
            commands::remove_worktree,
            commands::lock_worktree,
            commands::prune_worktrees,
            commands::file_history,
            commands::line_history,
            commands::commit_pull_request,
            commands::discard_lines,
            commands::commit,
            commands::hooks_info,
            commands::link_hooks,
            commands::copy_hooks,
            commands::unset_hooks_path,
            commands::remove_hook,
            commands::set_hook_enabled,
            commands::global_hooks_info,
            commands::set_global_hooks_dir,
            commands::default_global_hooks_dir,
            commands::set_global_hook_enabled,
            commands::read_global_hook,
            commands::write_global_hook,
            commands::delete_global_hook,
            commands::set_use_global_hooks,
            commands::sources_info,
            commands::add_source,
            commands::set_source_options,
            commands::remove_source,
            commands::check_sources,
            commands::update_source,
            commands::rollback_source,
            commands::source_branches,
            commands::resolve_source_skill,
            commands::set_sources_check_hours,
            commands::use_source_hooks,
            commands::global_skills,
            commands::repo_sources,
            commands::deploy_to_repo,
            commands::update_repo_deployments,
            commands::resolve_repo_deployment,
            commands::ignore_repo_source_version,
            commands::remove_repo_deployment,
            commands::repo_deployment_conflict,
            commands::refresh_repos_sources,
            commands::deploy_rules,
            commands::set_deploy_rule,
            commands::deploy_plan,
            commands::apply_deploy_plan,
            commands::head_message,
            commands::checkout,
            commands::checkout_commit,
            commands::create_branch,
            commands::delete_branch,
            commands::rename_branch,
            commands::set_upstream,
            commands::merge_states,
            commands::merge,
            commands::rebase,
            commands::interactive_rebase_todo,
            commands::interactive_rebase,
            commands::cherry_pick,
            commands::revert,
            commands::reset,
            commands::create_tag,
            commands::delete_tag,
            commands::continue_operation,
            commands::abort_operation,
            commands::skip_rebase_step,
            commands::conflicts,
            commands::resolve_conflict,
            commands::resolve_with,
            commands::merge_tools,
            commands::run_merge_tool,
            commands::stashes,
            commands::stash_save,
            commands::stash_apply,
            commands::stash_drop,
            commands::broken_refs,
            commands::remove_broken_refs,
            commands::add_remote,
            commands::remove_remote,
            commands::update_remote,
            commands::set_primary_remote,
            commands::ai_files,
            commands::read_repo_file,
            commands::tracked_files_with,
            commands::compare,
            commands::compare_patch,
            commands::save_compare_patch,
            commands::checkout_files,
            commands::write_repo_file,
            commands::delete_repo_file,
            commands::read_ignore,
            commands::write_ignore,
            commands::append_ignore,
            commands::ignore_preview,
            commands::read_attributes,
            commands::write_attributes,
            commands::attributes_preview,
            commands::renormalize,
            commands::untrack,
            commands::fetch,
            commands::pull,
            commands::push,
            commands::delete_remote_branch,
            commands::delete_remote_tag,
            commands::clone,
            commands::submodules,
            commands::submodule_update,
            commands::submodule_add,
            commands::submodule_remove,
            commands::submodule_sync,
            commands::flow_config,
            commands::flow_init,
            commands::flow_disable,
            commands::flow_start,
            commands::flow_finish,
            commands::lfs_info,
            commands::external_git_info,
            commands::lfs_status,
            commands::lfs_install,
            commands::lfs_prune,
            commands::lfs_convert,
            commands::lfs_track,
            commands::lfs_untrack,
            commands::lfs_pull,
            commands::accounts,
            commands::save_account,
            commands::delete_account,
            commands::set_default_account,
            commands::set_account_repo_filter,
            commands::check_account,
            commands::check_account_input,
            commands::remote_repos,
            commands::pull_requests,
            commands::entra_start,
            commands::entra_wait,
            commands::entra_cancel,
            commands::github_device_available,
            commands::github_device_start,
            commands::github_device_wait,
            commands::github_device_cancel,
            commands::jira_set_token,
            commands::jira_has_token,
            commands::jira_test,
            commands::jira_issues,
            commands::jira_my_issues,
            commands::check_update,
            commands::download_update,
            commands::install_update,
            commands::find_clone,
            commands::org_owners,
            commands::org_repos,
            commands::org_pull_requests,
            commands::issues,
            commands::code_scanning_alerts,
            commands::code_scanning_alert,
            commands::security_alerts,
            commands::dependency_review,
            commands::branch_artifacts,
            commands::artifact_sarif,
            commands::read_sarif,
            commands::host_status,
            commands::readme,
            commands::repo_image,
            commands::run_readme_command,
            commands::issue_detail,
            commands::issue_meta,
            commands::issue_titles,
            commands::create_issue,
            commands::update_issue,
            commands::comment_issue,
            commands::projects,
            commands::project_board,
            commands::move_project_item,
            commands::add_to_project,
            commands::pr_detail,
            commands::pr_submit_review,
            commands::pr_reply,
            commands::pr_resolve_thread,
            commands::pr_file_patch,
            commands::pr_set_file_viewed,
            commands::pr_comment,
            commands::ai_review_pr,
            commands::create_project,
            commands::ssh_keys,
            commands::generate_ssh_key,
            commands::upload_ssh_key,
            commands::ai_status,
            commands::ai_policy,
            commands::assistant_agents,
            commands::assistant_threads,
            commands::assistant_transcript,
            commands::assistant_start,
            commands::assistant_send,
            commands::assistant_permission,
            commands::assistant_permission_mode,
            commands::assistant_cancel,
            commands::assistant_stop,
            commands::assistant_delete,
            commands::assistant_work,
            commands::set_ai_key,
            commands::ai_check,
            commands::ai_local_models,
            commands::verify_remote,
            commands::repo_snapshots,
            commands::save_settings_file,
            commands::open_settings_file,
            commands::programs,
            commands::display_info,
            commands::set_ui_zoom,
            commands::set_terminal_command,
            commands::set_merge_tool,
            commands::open_path,
            commands::reveal_path,
            commands::registry_load,
            commands::registry_save,
            commands::registry_relink,
            commands::mcp_info,
            commands::agent_tasks,
            commands::agent_task,
            commands::start_agent_task,
            commands::claude_status,
            commands::claude_sessions,
            commands::start_claude_session,
            commands::set_mcp_settings,
            commands::mcp_reply,
            commands::ai_commit_message,
            commands::ai_hook_script,
            commands::ai_explain_commit,
            commands::ai_review,
            commands::ai_explain_branch,
            commands::ai_resolve_conflicts,
            commands::ai_assistant_file,
            commands::personal_skills,
            commands::read_personal_skill,
            commands::write_personal_skill,
            commands::delete_personal_skill,
            commands::copilot_status,
            commands::copilot_login,
            commands::copilot_login_cancel,
            commands::ai_cancel,
            commands::summaries,
            commands::change_count,
            commands::activity,
            commands::repo_stats,
            commands::branch_stats,
            commands::global_identity,
            commands::set_global_identity,
            commands::repo_identity,
            commands::set_repo_identity,
            commands::repo_settings,
            commands::set_repo_settings,
            commands::set_repo_inherit,
            commands::common_rules,
            commands::set_common_rules,
            commands::workspace_rules,
            commands::set_workspace_rules,
            commands::remove_workspace_rules,
            commands::signing_keys,
            commands::test_signing,
            commands::scan_workspace,
            commands::avatars,
            commands::file_blob,
        ])
        .build(tauri::generate_context!())
        .expect("erreur au lancement de Gitsune")
        .run(|app, event| {
            // Fermeture : le pont MCP n'est plus joignable, son fichier est retiré.
            if let tauri::RunEvent::Exit = event {
                if let Some(state) = app.try_state::<AppState>() {
                    if let Some(bridge) = &state.mcp_bridge {
                        bridge.publish(false);
                    }
                }
            }
        });
}

#[cfg(test)]
mod tests {
    #[test]
    fn identifiant_aligne_sur_la_configuration() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(conf["identifier"], super::IDENTIFIER);
    }
}
