/** 本機 localStorage 儲存（試行版） */
(function (global) {
  'use strict';
  var KEY = 'ats-trial-v1';

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function save(state) {
    localStorage.setItem(KEY, JSON.stringify(state));
  }
  function clear() { localStorage.removeItem(KEY); }

  global.ATSStore = { load: load, save: save, clear: clear, KEY: KEY };
})(typeof window !== 'undefined' ? window : globalThis);
