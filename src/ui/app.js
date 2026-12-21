// Starts the interface.
import { get } from './core.js';
import { results } from './results.js';
import { ready, state } from './shell.js';
import { sources } from './sources.js';

// The token has done its work once the cookie is set. Keep it out of the address bar.
if (location.search) history.replaceState(null, '', '/');

Object.assign(state, await get('state'));
ready();
// A scan can be there already: the page was loaded again, or the command line named a source.
if ((await get('status')).scan) results();
else sources();
