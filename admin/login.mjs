import { auth } from './runtime.mjs';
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
    location.replace('/admin/');
  } catch (failure) {
    error.textContent = failure.message;
    button.disabled = false;
    button.textContent = 'כניסה';
  } finally {
    form.elements.password.value = '';
  }
});
