import { auth } from './runtime.mjs';
import { managerContractPath } from './contract-route.mjs';
import { connectInstall, installHelp } from './pwa.mjs';

document.querySelector('[data-install]').insertAdjacentHTML('afterend', installHelp);
connectInstall();

const form = document.querySelector('#login');
const button = form.querySelector('button');
const error = document.querySelector('.error');

form.addEventListener('submit', async event => {
  event.preventDefault();
  error.textContent = '';
  button.disabled = true;
  button.textContent = 'מתחבר…';
  try {
    await auth.signIn(form.elements.email.value.trim(), form.elements.password.value);
    const next = managerContractPath(new URLSearchParams(location.search).get('next'));
    location.replace(next || '/admin/');
  } catch (failure) {
    error.textContent = failure.message;
    button.disabled = false;
    button.textContent = 'כניסה';
  } finally {
    form.elements.password.value = '';
  }
});
