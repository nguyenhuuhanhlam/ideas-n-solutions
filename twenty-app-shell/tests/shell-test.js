// Kiểm thử app khung: auth demo, guard, routing, panel/⌘K, schema+repository generic.
// Chạy: cd ~/workspace/hl-test && NODE_PATH=$HOME/workspace/hl-test/node_modules node ~/workspace/twenty-app-shell/tests/shell-test.js
const path = require('path');
const { JSDOM } = require('jsdom');
const ROOT = path.join(process.env.HOME, 'workspace/twenty-app-shell');
const dom = new JSDOM(`<!doctype html><body><div id="app"></div>
  <div id="overlay-root"></div><div id="toast-root"></div></body>`,
  { url: 'http://localhost:4174/', pretendToBeVisual: true });
global.window = dom.window; global.document = dom.window.document;
global.localStorage = dom.window.localStorage;
global.sessionStorage = dom.window.sessionStorage;
global.location = dom.window.location;
global.history = dom.window.history;
global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
global.matchMedia = () => ({ matches: false, addEventListener() {} });
let pass = 0, fail = 0;
const check = (n, c) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', n); };

(async () => {
  const { OBJECTS } = await import(path.join(ROOT, 'src/data/schema.js'));
  const { repository } = await import(path.join(ROOT, 'src/core/repository.js'));
  const auth = await import(path.join(ROOT, 'src/core/auth.js'));
  const store = await import(path.join(ROOT, 'src/core/store.js'));
  const app = await import(path.join(ROOT, 'src/app/app.js'));
  const { state, navigate, emit } = store;

  check('schema rỗng (chưa nghiệp vụ)', Object.keys(OBJECTS).length === 0);

  // Repository generic
  const rec = repository.create('items', { name: 'A', amount: 5 });
  check('repository create có id/timestamp', !!rec.id && !!rec.createdAt);
  check('repository list/get', repository.list('items').length === 1
    && repository.get('items', rec.id).name === 'A');
  repository.update('items', rec.id, { amount: 9 });
  check('repository update', repository.get('items', rec.id).amount === 9);
  repository.remove('items', rec.id);
  check('repository remove', repository.list('items').length === 0);

  // Auth demo
  let threw = false;
  try { await auth.signIn('demo@app.local', 'sai', true); } catch { threw = true; }
  check('signIn sai mật khẩu bị chặn', threw && !auth.getSession());
  const user = await auth.signIn('demo@app.local', 'demo1234', true);
  check('signIn đúng + phiên lưu local', user.email === 'demo@app.local'
    && auth.getSession()?.email === 'demo@app.local');
  check('không lưu mật khẩu trong phiên',
    !localStorage.getItem('twenty-app-shell-session').includes('demo1234'));

  // Guard + khung
  state.user = null; app.startApp();
  check('chưa đăng nhập thấy Login, không thấy sidebar',
    !!document.querySelector('.login-card') && !document.querySelector('.sidebar'));
  state.user = user; state.profileName = user.name; emit();
  check('đăng nhập xong thấy sidebar + Home',
    !!document.querySelector('.sidebar') && document.body.textContent.includes('Nothing here yet'));
  check('sidebar có Home/Blank/Settings, không có CRM',
    document.body.textContent.includes('Blank page')
    && !document.body.textContent.includes('Companies')
    && !document.body.textContent.includes('Opportunities'));

  navigate('blank');
  check('route Blank page + hash', document.body.textContent.includes('Copy this page')
    && location.hash === '#/blank');
  navigate('settings', 'experience');
  check('Settings Experience có Appearance 3 lựa chọn',
    document.querySelectorAll('.appearance-option').length === 3
    && location.hash === '#/settings/experience');
  store.setColorScheme('Dark');
  check('theme Dark áp lên document', document.documentElement.dataset.theme === 'dark');
  store.setColorScheme('Light');

  app.actions.openCommand();
  check('command menu mở, có Go to/Log out',
    !!document.querySelector('.cmd-box')
    && document.body.textContent.includes('Go to Blank page')
    && document.body.textContent.includes('Log out'));
  state.commandOpen = false; emit();

  app.actions.openPanel();
  check('side panel generic mở', !!document.querySelector('.side-panel'));
  app.actions.closePanel(); emit();

  // Đặt dữ liệu đặc thù: khai báo schema là có trang bảng + sidebar tự thêm mục
  OBJECTS.items = {
    label: 'Items', singular: 'Item', icon: 'list', color: '#4762d5', shape: 'square',
    columns: [
      { key: 'name', label: 'Items', icon: 'list', type: 'name', width: 260 },
      { key: 'status', label: 'Status', icon: 'layers', type: 'tag', width: 140,
        options: ['Todo', 'Done'] },
      { key: 'amount', label: 'Amount', icon: 'dollar', type: 'money', width: 130 },
    ],
  };
  repository.create('items', { name: 'First item', status: 'Todo', amount: 1200 });
  navigate('object:items');
  check('trang object sinh từ schema: bảng + hàng + đếm',
    !!document.querySelector('table.records')
    && document.body.textContent.includes('First item')
    && document.body.textContent.includes('All Items'));
  check('sidebar tự có mục Items', [...document.querySelectorAll('.sb-item')]
    .some((b) => b.textContent.includes('Items')));
  document.querySelector('tbody tr').click();
  check('bấm hàng mở panel sửa trường', !!document.querySelector('.side-panel .field-input'));
  const nameInput = document.querySelector('.side-panel .field-input[data-key="name"]');
  nameInput.value = 'Renamed item';
  nameInput.dispatchEvent(new dom.window.Event('change'));
  check('sửa trường trong panel tự lưu vào repository',
    repository.list('items')[0].name === 'Renamed item');
  delete OBJECTS.items;
  repository.clear('items');

  await auth.signOut();
  check('signOut xóa phiên', !auth.getSession());

  console.log(`\n${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
