//! Compte Windows de la session (authentification intégrée : Kerberos, sinon NTLM) pour un
//! Azure DevOps Server local. reqwest ne sait pas négocier ces schémas : la requête passe
//! alors par WinHTTP, qui s'en charge avec l'identité de l'utilisateur connecté. Aucun mot
//! de passe ni jeton n'est saisi, stocké ou transmis à l'interface.

use gitsune_core::Error;

/// Envoie la requête avec le compte Windows de la session (sous Windows seulement).
#[cfg(not(windows))]
pub async fn send(_request: reqwest::Request) -> Result<reqwest::Response, Error> {
    Err(gitsune_core::err!(WindowsAuthUnsupported))
}

#[cfg(windows)]
pub async fn send(request: reqwest::Request) -> Result<reqwest::Response, Error> {
    use gitsune_core::err;
    use reqwest::ResponseBuilderExt;

    let url = request.url().clone();
    if url.scheme() != "https" {
        // Jamais d'authentification intégrée en clair.
        return Err(err!(InsecureUrl, url.as_str()));
    }
    let method = request.method().as_str().to_string();
    let headers: Vec<(String, String)> = request
        .headers()
        .iter()
        .filter_map(|(k, v)| Some((k.as_str().to_string(), v.to_str().ok()?.to_string())))
        .collect();
    let body = request
        .body()
        .and_then(|b| b.as_bytes())
        .map(<[u8]>::to_vec)
        .unwrap_or_default();
    let target = url.clone();
    let reply =
        tauri::async_runtime::spawn_blocking(move || imp::send(&method, &target, &headers, &body))
            .await
            .map_err(|e| err!(Task).detail(e))??;
    let host = url.host_str().unwrap_or_default().to_string();
    let mut builder = http::Response::builder().status(reply.status).url(url);
    if let Some(content_type) = reply.content_type {
        builder = builder.header("Content-Type", content_type);
    }
    let response = builder
        .body(reply.body)
        .map_err(|e| err!(ProviderApi, host).detail(e))?;
    Ok(reqwest::Response::from(response))
}

#[cfg(windows)]
mod imp {
    use std::ffi::c_void;
    use std::ptr::{null, null_mut};

    use gitsune_core::{err, Error};
    use windows_sys::Win32::Foundation::GetLastError;
    use windows_sys::Win32::Networking::WinHttp::*;

    pub struct Reply {
        pub status: u16,
        pub content_type: Option<String>,
        pub body: Vec<u8>,
    }

    /// Poignée WinHTTP fermée en fin de portée.
    struct Handle(*mut c_void);

    impl Drop for Handle {
        fn drop(&mut self) {
            if !self.0.is_null() {
                // SAFETY : poignée ouverte par WinHTTP et fermée une seule fois.
                unsafe { WinHttpCloseHandle(self.0) };
            }
        }
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn failure(what: &str, host: &str) -> Error {
        // SAFETY : lecture de l'erreur du fil courant.
        let code = unsafe { GetLastError() };
        err!(Network, host).detail(format!("WinHTTP {what} : erreur {code}"))
    }

    fn open(handle: *mut c_void, what: &str, host: &str) -> Result<Handle, Error> {
        if handle.is_null() {
            Err(failure(what, host))
        } else {
            Ok(Handle(handle))
        }
    }

    fn set_u32(request: &Handle, option: u32, value: u32) {
        // SAFETY : option à valeur entière, tampon de 4 octets valide pendant l'appel.
        unsafe {
            WinHttpSetOption(
                request.0,
                option,
                &value as *const u32 as *const c_void,
                std::mem::size_of::<u32>() as u32,
            )
        };
    }

    fn status(request: &Handle) -> u16 {
        let mut code: u32 = 0;
        let mut size = std::mem::size_of::<u32>() as u32;
        // SAFETY : tampon de 4 octets pour un en-tête numérique.
        unsafe {
            WinHttpQueryHeaders(
                request.0,
                WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                null(),
                &mut code as *mut u32 as *mut c_void,
                &mut size,
                null_mut(),
            )
        };
        code as u16
    }

    fn content_type(request: &Handle) -> Option<String> {
        let mut buffer = vec![0u16; 256];
        let mut size = (buffer.len() * 2) as u32;
        // SAFETY : tampon de `size` octets ; WinHTTP y écrit au plus cette taille.
        let ok = unsafe {
            WinHttpQueryHeaders(
                request.0,
                WINHTTP_QUERY_CONTENT_TYPE,
                null(),
                buffer.as_mut_ptr() as *mut c_void,
                &mut size,
                null_mut(),
            )
        };
        (ok != 0).then(|| String::from_utf16_lossy(&buffer[..size as usize / 2]))
    }

    fn read_body(request: &Handle, host: &str) -> Result<Vec<u8>, Error> {
        let mut body = Vec::new();
        loop {
            let mut available: u32 = 0;
            // SAFETY : compteur valide pendant l'appel.
            if unsafe { WinHttpQueryDataAvailable(request.0, &mut available) } == 0 {
                return Err(failure("lecture", host));
            }
            if available == 0 {
                return Ok(body);
            }
            let start = body.len();
            body.resize(start + available as usize, 0);
            let mut read: u32 = 0;
            // SAFETY : `available` octets réservés à partir de `start`.
            let ok = unsafe {
                WinHttpReadData(
                    request.0,
                    body[start..].as_mut_ptr() as *mut c_void,
                    available,
                    &mut read,
                )
            };
            if ok == 0 {
                return Err(failure("lecture", host));
            }
            body.truncate(start + read as usize);
        }
    }

    pub fn send(
        method: &str,
        url: &reqwest::Url,
        headers: &[(String, String)],
        body: &[u8],
    ) -> Result<Reply, Error> {
        let host = url.host_str().unwrap_or_default().to_string();
        let port = url.port_or_known_default().unwrap_or(443);
        let path = match url.query() {
            Some(query) => format!("{}?{query}", url.path()),
            None => url.path().to_string(),
        };
        let agent = wide("Gitsune");
        // SAFETY : chaînes terminées par un zéro, valides pendant les appels.
        let session = open(
            unsafe {
                WinHttpOpen(
                    agent.as_ptr(),
                    WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
                    null(),
                    null(),
                    0,
                )
            },
            "session",
            &host,
        )?;
        let server = wide(&host);
        let connection = open(
            unsafe { WinHttpConnect(session.0, server.as_ptr(), port, 0) },
            "connexion",
            &host,
        )?;
        let verb = wide(method);
        let object = wide(&path);
        let request = open(
            unsafe {
                WinHttpOpenRequest(
                    connection.0,
                    verb.as_ptr(),
                    object.as_ptr(),
                    null(),
                    null(),
                    null(),
                    WINHTTP_FLAG_SECURE,
                )
            },
            "requête",
            &host,
        )?;
        // Identité de la session envoyée à ce serveur (choisi par l'utilisateur pour ce
        // compte) même s'il n'est pas dans la zone intranet ; pas de redirection suivie
        // (l'identité ne doit pas partir ailleurs).
        set_u32(
            &request,
            WINHTTP_OPTION_AUTOLOGON_POLICY,
            WINHTTP_AUTOLOGON_SECURITY_LEVEL_LOW,
        );
        set_u32(
            &request,
            WINHTTP_OPTION_REDIRECT_POLICY,
            WINHTTP_OPTION_REDIRECT_POLICY_NEVER,
        );
        let mut extra = String::new();
        for (name, value) in headers {
            if !name.eq_ignore_ascii_case("authorization") {
                extra.push_str(&format!("{name}: {value}\r\n"));
            }
        }
        if !extra.is_empty() {
            let extra = wide(&extra);
            // SAFETY : en-têtes terminés par un zéro (longueur -1 : jusqu'au zéro).
            unsafe {
                WinHttpAddRequestHeaders(
                    request.0,
                    extra.as_ptr(),
                    u32::MAX,
                    WINHTTP_ADDREQ_FLAG_ADD | WINHTTP_ADDREQ_FLAG_REPLACE,
                )
            };
        }

        // Défi 401 : Negotiate (Kerberos, sinon NTLM) avec les identifiants de la session,
        // au plus deux tours.
        for attempt in 0..3 {
            let (data, len) = if body.is_empty() {
                (null(), 0)
            } else {
                (body.as_ptr() as *const c_void, body.len() as u32)
            };
            // SAFETY : corps valide pendant l'appel (envoi synchrone).
            let sent = unsafe { WinHttpSendRequest(request.0, null(), 0, data, len, len, 0) };
            if sent == 0 {
                return Err(failure("envoi", &host));
            }
            // SAFETY : poignée de requête valide.
            if unsafe { WinHttpReceiveResponse(request.0, null_mut()) } == 0 {
                return Err(failure("réponse", &host));
            }
            let code = status(&request);
            if code == 401 && attempt < 2 {
                let (mut supported, mut first, mut target) = (0u32, 0u32, 0u32);
                // SAFETY : compteurs valides pendant l'appel.
                let ok = unsafe {
                    WinHttpQueryAuthSchemes(request.0, &mut supported, &mut first, &mut target)
                };
                let scheme = if supported & WINHTTP_AUTH_SCHEME_NEGOTIATE != 0 {
                    WINHTTP_AUTH_SCHEME_NEGOTIATE
                } else if supported & WINHTTP_AUTH_SCHEME_NTLM != 0 {
                    WINHTTP_AUTH_SCHEME_NTLM
                } else {
                    0
                };
                if ok != 0 && scheme != 0 {
                    // Identifiants nuls : ceux de l'utilisateur connecté.
                    // SAFETY : poignée valide, identifiants nuls autorisés pour ces schémas.
                    unsafe {
                        WinHttpSetCredentials(request.0, target, scheme, null(), null(), null_mut())
                    };
                    // Corps de la réponse 401 lu avant de renvoyer la requête.
                    let _ = read_body(&request, &host);
                    continue;
                }
            }
            return Ok(Reply {
                status: code,
                content_type: content_type(&request),
                body: read_body(&request, &host)?,
            });
        }
        Err(err!(WindowsAuthRejected, host))
    }
}
