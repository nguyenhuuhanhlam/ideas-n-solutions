import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import '@astryxdesign/theme-neutral/fonts.css';
import './typography.css';
import './nsdt.css';

import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Theme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral';
import App from './App.jsx';

// Chế độ giao diện: 'system' | 'light' | 'dark' (ThemeMode của Astryx).
// Lựa chọn lưu ở localStorage; lần đầu mặc định theo hệ thống.
const THEME_MODE_KEY = 'theme-mode';
const THEME_MODES = ['system', 'light', 'dark'];

function initialThemeMode() {
  try {
    const saved = window.localStorage.getItem(THEME_MODE_KEY);
    if (THEME_MODES.includes(saved)) return saved;
  } catch {
    // localStorage không dùng được thì vẫn chạy với mặc định hệ thống.
  }
  return 'system';
}

function Root() {
  const [themeMode, setThemeMode] = useState(initialThemeMode);

  useEffect(() => {
    try {
      window.localStorage.setItem(THEME_MODE_KEY, themeMode);
    } catch {
      // Bỏ qua nếu không ghi được; lựa chọn vẫn áp dụng trong phiên này.
    }
  }, [themeMode]);

  return (
    <Theme theme={neutralTheme} mode={themeMode}>
      <App themeMode={themeMode} setThemeMode={setThemeMode} />
    </Theme>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
