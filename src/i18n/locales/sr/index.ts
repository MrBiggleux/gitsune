import type { Messages } from '../../index';
import { common } from './common';
import { app } from './app';
import { home } from './home';
import { repo } from './repo';
import { dialogs } from './dialogs';
import { errors } from './errors';

export const sr: Messages = { common, app, home, repo, dialogs, errors };
