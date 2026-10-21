import type { Messages } from '../../index';
import { common } from './common';
import { app } from './app';
import { home } from './home';
import { repo } from './repo';
import { dialogs } from './dialogs';
import { errors } from './errors';
import { layout } from './layout';
import { links } from './links';
import { identity } from './identity';
import { workspaces } from './workspaces';
import { submodules } from './submodules';
import { spell } from './spell';
import { stats } from './stats';

export const sr: Messages = {
  common,
  app,
  home,
  repo,
  dialogs,
  errors,
  workspaces,
  layout,
  links,
  identity,
  submodules,
  spell,
  stats,
};
