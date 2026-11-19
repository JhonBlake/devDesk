import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createTranslator, normalizeLocale, STORAGE_KEY } from '../i18n.cjs';

const DEFAULT = { ...createTranslator('zh-CN'), setLocale: () => {}, storageError: '' };
const I18nContext = createContext(DEFAULT);
export function I18nProvider({ children }) {
  const [locale, updateLocale] = useState(() => {
    try { return normalizeLocale(window.localStorage.getItem(STORAGE_KEY)); }
    catch (_) { return 'zh-CN'; }
  });
  const [storageError, setStorageError] = useState('');
  const translator = useMemo(() => createTranslator(locale), [locale]);
  const setLocale = useCallback(value => {
    const next = normalizeLocale(value);
    updateLocale(next);
    try { window.localStorage.setItem(STORAGE_KEY, next); setStorageError(''); }
    catch (_) { setStorageError('语言已切换，但无法保存偏好；重启后可能恢复默认语言。'); }
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = translator.t('DevDesk · 离线开发工具箱');
    // This narrow IPC only updates native UI language. Preferences stay in the
    // same portable data/runtime profile as the existing theme preference.
    window.devdesk?.setLocale?.(locale).catch(() => {});
  }, [locale, translator]);
  const value = useMemo(() => ({ ...translator, setLocale, storageError }), [translator, setLocale, storageError]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
export const useI18n = () => useContext(I18nContext);
export { I18nContext };
