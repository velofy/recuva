// Starts the interface.
import { get } from './core.js';
import { state } from './shell.js';
import { sources } from './sources.js';

// The token has done its work once the cookie is set. Keep it out of the address bar.
if (location.search) history.replaceState(null, '', '/');

Object.assign(state, await get('state'));
sources();
