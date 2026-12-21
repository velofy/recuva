// The token has done its work once the cookie is set. Keep it out of the address bar.
if (location.search) history.replaceState(null, '', '/');
