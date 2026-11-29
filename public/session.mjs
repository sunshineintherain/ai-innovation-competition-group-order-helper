const key = 'campus_tab_session';

export function sessionToken() {
  return sessionStorage.getItem(key);
}

export function setSessionToken(token) {
  if (token) sessionStorage.setItem(key, token);
  else sessionStorage.removeItem(key);
}

export function sessionFetch(path, body, token = sessionToken()) {
  const headers = new Headers();
  if (token) headers.set('Authorization', 'Bearer ' + token);
  const options = {headers, cache:'no-store', credentials:'omit'};
  if (body !== undefined) {
    headers.set('Content-Type', 'application/json');
    options.method = 'POST';
    options.body = JSON.stringify(body);
  }
  return fetch(path, options);
}
