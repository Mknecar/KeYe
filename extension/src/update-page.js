'use strict';
mountUpdates(document,action=>chrome.runtime.sendMessage({scope:'keye-update',action}),
  chrome.runtime.getManifest().version)();
