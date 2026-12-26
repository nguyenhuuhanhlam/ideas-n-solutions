// Màn đăng nhập — tạo mới theo ngôn ngữ UI Twenty (bản Twenty UI Platform chưa có login).
import { el, esc, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { APP } from '../config.js';
import { DEMO_ACCOUNT, signIn } from '../core/auth.js';
import { state, emit } from '../core/store.js';

export function renderLogin() {
  const root = el(`<div class="login-wrap">
    <form class="login-card" novalidate>
      <div class="login-logo">${esc(APP.name.slice(0, 1).toUpperCase())}</div>
      <h1>Sign in to ${esc(state.workspaceName)}</h1>
      <p class="login-sub">Enter your email and password to continue.</p>
      <div class="login-error" role="alert"></div>
      <div class="login-field">
        <label class="field-label" for="login-email">Email</label>
        <input class="input" id="login-email" type="email" autocomplete="username"
          placeholder="you@company.com">
      </div>
      <div class="login-field">
        <label class="field-label" for="login-password">Password</label>
        <div class="login-password">
          <input class="input" id="login-password" type="password"
            autocomplete="current-password" placeholder="Your password">
          <button type="button" class="icon-btn login-eye" title="Show password"
            aria-label="Show password">${icon('eye', 16)}</button>
        </div>
      </div>
      <div class="login-row">
        <label class="login-remember"><input type="checkbox" id="login-remember" checked>
          Remember me</label>
        <button type="button" class="login-forgot">Forgot password?</button>
      </div>
      <button type="submit" class="btn btn-accent login-submit">Sign in</button>
      <div class="login-demo">
        Demo account: <code>${esc(DEMO_ACCOUNT.email)}</code> / <code>${esc(DEMO_ACCOUNT.password)}</code>
        <button type="button" class="login-fill">Fill in</button>
      </div>
    </form>
  </div>`);

  const form = root.querySelector('form');
  const email = root.querySelector('#login-email');
  const password = root.querySelector('#login-password');
  const remember = root.querySelector('#login-remember');
  const error = root.querySelector('.login-error');
  const submit = root.querySelector('.login-submit');
  const eye = root.querySelector('.login-eye');

  const showError = (msg, field) => {
    error.textContent = msg;
    error.classList.add('show');
    email.classList.toggle('invalid', field === email);
    password.classList.toggle('invalid', field === password);
    field?.focus();
  };

  eye.onclick = () => {
    const show = password.type === 'password';
    password.type = show ? 'text' : 'password';
    eye.innerHTML = icon(show ? 'eyeOff' : 'eye', 16);
    eye.title = show ? 'Hide password' : 'Show password';
    password.focus();
  };
  root.querySelector('.login-fill').onclick = () => {
    email.value = DEMO_ACCOUNT.email;
    password.value = DEMO_ACCOUNT.password;
    error.classList.remove('show');
    submit.focus();
  };
  root.querySelector('.login-forgot').onclick = () =>
    toast('Password reset needs a real auth provider (demo)');

  form.onsubmit = async (e) => {
    e.preventDefault();
    error.classList.remove('show');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim()))
      return showError('Enter a valid email address.', email);
    if (!password.value) return showError('Enter your password.', password);
    submit.disabled = true;
    submit.textContent = 'Signing in…';
    try {
      state.user = await signIn(email.value, password.value, remember.checked);
      if (!state.profileName) state.profileName = state.user.name;
      emit();
    } catch (err) {
      submit.disabled = false;
      submit.textContent = 'Sign in';
      showError(err.message, password);
      password.select();
    }
  };

  requestAnimationFrame(() => email.focus());
  return root;
}
