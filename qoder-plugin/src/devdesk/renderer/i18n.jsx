import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createTranslator, normalizeLocale, STORAGE_KEY } from '../i18n.cjs';

const DEFAULT = { ...createTranslator('zh-CN'), setLocale: () => {}, storageError: '' };
const I18nContext = createContext(DEFAULT);
export function I18nProvider({ children }) {
  const [locale, updateLocale] = useState(() => {
    let stored = null;
    try { stored = window.localStorage.getItem(STORAGE_KEY); } catch (_) { /* Storage is optional. */ }
    // Without a stored choice the interface follows the Qoder host language.
    return stored ? normalizeLocale(stored) : /^en/i.test(String(window.devdesk?.host?.locale || '')) ? 'en' : 'zh-CN';
  });
  const [storageError, setStorageError] = useState('');
  const translator = useMemo(() => createTranslator(locale), [locale]);
  const setLocale = useCallback(value => {
    const next = normalizeLocale(value);
    updateLocale(next);
    try { window.localStorage.setItem(STORAGE_KEY, next); setStorageError(''); }
    catch (_) { setStorageError('语言已切换，但无法保存偏好；下次打开可能恢复默认语言。'); }
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = translator.t('DevDesk · Qoder 开发工具箱');
    // Only update bridge messages; this never changes the Qoder language or desktop preferences.
    window.devdesk?.setLocale?.(locale).catch(() => {});
  }, [locale, translator]);
  const value = useMemo(() => ({ ...translator, setLocale, storageError }), [translator, setLocale, storageError]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
export const useI18n = () => useContext(I18nContext);
export { I18nContext };
