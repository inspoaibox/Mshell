// Keep existing component assertions deterministic while production defaults
// to English for a fresh installation.
if (typeof localStorage !== 'undefined') localStorage.setItem('locale', 'zh-CN')
