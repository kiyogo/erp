/* KIYOVN OS -> Official GenOffice Same-Origin Web Bridge
 * Loaded synchronously before each GenOffice Vite module bundle.
 * Connects window.desktop / window.desktopApi / window.pdfApi / window.markdownApi /
 * window.htmlApi / window.whiteboard / window.slidesApi / window.projectApi / window.aiNamingApi
 * directly to window.parent.__KIYOVN_GENOFFICE_HOSTS__[tabId].
 */
(function () {
  'use strict';

  var params = new URLSearchParams(window.location.search || '');
  var tabId = params.get('tabId') || '';
  var scriptEl = document.currentScript;
  var appName = (scriptEl && scriptEl.getAttribute('data-genoffice-app')) || params.get('app') || 'docs';
  var appBasePath = (function () {
    var pathname = window.location.pathname || '';
    var idx = pathname.indexOf('/genoffice/');
    return idx > 0 ? pathname.slice(0, idx) : '';
  })();

  // Prevent dark flash while GenOffice iframe initializes on light theme
  try {
    var parentDark = Boolean(window.parent && window.parent.document && window.parent.document.documentElement.classList.contains('theme-dark'));
    document.documentElement.setAttribute('data-theme', parentDark ? 'dark' : 'light');
    document.documentElement.style.backgroundColor = parentDark ? '#181a1f' : '#ffffff';
  } catch (_bgErr) {
    document.documentElement.style.backgroundColor = '#ffffff';
  }

  // Never auto-open the AI side panel on fresh document open across all 7 apps.
  // Users can still open KIYOVN AI anytime by clicking the AI button on the Ribbon.
  var AI_SHOW_STORAGE_KEYS = [
    'docsapp.showAi',
    'sheetsapp.showAi',
    'pdfapp.showAi',
    'mdapp.showAi',
    'htmlapp.showAi',
    'slidesapp.showAi',
    'wb.showAi',
    'whiteboard.showAi',
    'genoffice.showAi',
  ];
  try {
    for (var kIdx = 0; kIdx < AI_SHOW_STORAGE_KEYS.length; kIdx++) {
      window.localStorage.setItem(AI_SHOW_STORAGE_KEYS[kIdx], '0');
    }
  } catch (_storageErr) {
    // Ignore restricted storage contexts
  }

  var DEFAULT_AI_PANEL_PREFS = {
    side: 'right',
    fontSize: 'default',
    customFontSize: 14,
    spellcheck: true,
    openInNewDocs: false,
    showAiSidebar: true,
    showAiAskTrigger: false,
  };

  function getHost() {
    try {
      var hosts = window.parent && window.parent.__KIYOVN_GENOFFICE_HOSTS__;
      if (hosts && tabId && hosts[tabId]) {
        return hosts[tabId];
      }
    } catch (_e) {
      // Standalone fallback
    }
    return null;
  }

  function createNoopUnsub() {
    return function () {};
  }

  function createSafeBridge(impl, defaultsMap) {
    return new Proxy(impl, {
      get: function (target, prop) {
        if (prop in target) {
          return target[prop];
        }
        if (typeof prop !== 'string') {
          return undefined;
        }
        if (defaultsMap && prop in defaultsMap) {
          return defaultsMap[prop];
        }
        if (prop.length > 2 && prop.startsWith('on') && prop[2] === prop[2].toUpperCase()) {
          return function () {
            return createNoopUnsub();
          };
        }
        if (
          prop.startsWith('report') ||
          prop.startsWith('notify') ||
          prop.startsWith('send') ||
          prop.startsWith('signal') ||
          prop.startsWith('ack') ||
          prop.startsWith('arm') ||
          prop.startsWith('claim') ||
          prop.startsWith('offer') ||
          prop.startsWith('reveal') ||
          prop.startsWith('release')
        ) {
          return function () {
            return undefined;
          };
        }
        if (
          prop.startsWith('list') ||
          prop.startsWith('getRecent') ||
          prop === 'skillsList' ||
          prop === 'kbList'
        ) {
          return function () {
            return Promise.resolve([]);
          };
        }
        return function () {
          return Promise.resolve(null);
        };
      },
    });
  }

  var listeners = {
    docsMenu: [],
    docsTheme: [],
    docsDocTheme: [],
    docsLang: [],
    docsAiStream: [],
    docsAiSettings: [],
    sheetsMenu: [],
    sheetsTheme: [],
    sheetsDocTheme: [],
    sheetsLang: [],
    sheetsAiStream: [],
    sheetsAiSettings: [],
    pdfSaveAs: [],
    pdfCloseSave: [],
    pdfPrint: [],
    pdfTheme: [],
    pdfLang: [],
    pdfAiStream: [],
    pdfAiSettings: [],
    mdSaveReq: [],
    mdCloseSave: [],
    mdTheme: [],
    mdDocTheme: [],
    mdLang: [],
    mdAiStream: [],
    mdAiSettings: [],
    htmlSaveReq: [],
    htmlCloseSave: [],
    htmlTheme: [],
    htmlLang: [],
    htmlAiStream: [],
    htmlAiSettings: [],
    wbTheme: [],
    wbLang: [],
    wbSaved: [],
    wbSaveReq: [],
    wbAiStream: [],
    wbAiSettings: [],
    slidesMenu: [],
    slidesTheme: [],
    slidesLang: [],
    slidesOpened: [],
    slidesHistory: [],
    slidesDeckChanged: [],
    slidesCloseSave: [],
    slidesAiStream: [],
    slidesAiSettings: [],
  };

  function addListener(list, fn) {
    if (typeof fn !== 'function') return createNoopUnsub();
    list.push(fn);
    return function () {
      var idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    };
  }

  function emit(list, a, b, c) {
    var snapshot = list.slice();
    for (var i = 0; i < snapshot.length; i++) {
      try {
        snapshot[i](a, b, c);
      } catch (err) {
        console.warn('[genoffice-bridge] listener error:', err);
      }
    }
  }

  // Latest HTML preview buffer for GenOffice HTML live preview iframe
  var latestHtmlPreview = '';
  window.addEventListener('message', function (ev) {
    if (!ev.data || ev.data.type !== 'kiyovn-html-preview-request') return;
    if (ev.source && typeof ev.source.postMessage === 'function') {
      try {
        ev.source.postMessage(
          { type: 'kiyovn-html-preview-render', html: latestHtmlPreview },
          '*',
        );
      } catch (_e) {
        // ignore
      }
    }
  });

  window.__KIYOVN_GENOFFICE_CLIENT__ = {
    appName: appName,
    tabId: tabId,
    triggerSave: function (saveAs) {
      if (appName === 'docs') {
        emit(listeners.docsMenu, saveAs ? 'save-as' : 'save');
      } else if (appName === 'sheets') {
        emit(listeners.sheetsMenu, saveAs ? 'save-as' : 'save');
      } else if (appName === 'markdown') {
        emit(listeners.mdSaveReq, saveAs ? 'saveAs' : 'save');
      } else if (appName === 'html') {
        emit(listeners.htmlSaveReq, saveAs ? 'saveAs' : 'save');
      } else if (appName === 'whiteboard') {
        emit(listeners.wbSaveReq, Boolean(saveAs));
      } else if (appName === 'slides') {
        emit(listeners.slidesMenu, saveAs ? 'save-as' : 'save');
      } else if (appName === 'pdf') {
        emit(listeners.pdfCloseSave, { flushAll: true });
      }
    },
    triggerPrint: function () {
      if (appName === 'docs') emit(listeners.docsMenu, 'print');
      else if (appName === 'sheets') emit(listeners.sheetsMenu, 'print');
      else if (appName === 'pdf') emit(listeners.pdfPrint);
      else window.print();
    },
    pushTheme: function (theme) {
      emit(listeners.docsTheme, theme);
      emit(listeners.sheetsTheme, theme);
      emit(listeners.pdfTheme, theme);
      emit(listeners.mdTheme, theme);
      emit(listeners.htmlTheme, theme);
      emit(listeners.wbTheme, theme);
      emit(listeners.slidesTheme, theme);
    },
    pushAiChunk: function (chunk) {
      emit(listeners.docsAiStream, chunk);
      emit(listeners.sheetsAiStream, chunk);
      emit(listeners.pdfAiStream, chunk);
      emit(listeners.mdAiStream, chunk);
      emit(listeners.htmlAiStream, chunk);
      emit(listeners.wbAiStream, chunk);
      emit(listeners.slidesAiStream, chunk);
    },
    pushSlidesEvent: function (channel, args) {
      var payload = Array.isArray(args) ? args[0] : args;
      if (channel === 'slides:history-changed') emit(listeners.slidesHistory, payload);
      else if (channel === 'slides:deck-changed') emit(listeners.slidesDeckChanged, payload);
      else if (channel === 'slides:opened') emit(listeners.slidesOpened, payload);
    },
    pushWhiteboardSaved: function (rev) {
      emit(listeners.wbSaved, rev);
    },
  };

  function getThemeValue() {
    var host = getHost();
    if (host && typeof host.getTheme === 'function') return host.getTheme();
    try {
      return window.parent.document.documentElement.classList.contains('theme-dark')
        ? 'dark'
        : 'light';
    } catch (_e) {
      return 'light';
    }
  }

  function getAuthorValue() {
    var host = getHost();
    if (host && typeof host.getAuthorName === 'function') return host.getAuthorName();
    return 'KIYOVN';
  }

  function getAiSettingsValue() {
    var host = getHost();
    if (host && typeof host.getAiSettings === 'function') return host.getAiSettings();
    return Promise.resolve({
      provider: 'custom',
      customEndpoint: 'kiyovn-erp',
      customEndpoints: [
        {
          id: 'kiyovn-erp',
          name: 'KIYOVN AI',
          baseUrl: appBasePath + '/api/v1/ai',
          apiKey: 'kiyovn-erp',
          model: 'KIYOVN AI',
          models: ['KIYOVN AI'],
        },
      ],
      providers: {},
    });
  }

  function setAiSettingsValue(settings) {
    var host = getHost();
    if (host && typeof host.setAiSettings === 'function') {
      return host.setAiSettings(settings).then(function () {
        emit(listeners.docsAiSettings);
        emit(listeners.sheetsAiSettings);
        emit(listeners.pdfAiSettings);
        emit(listeners.mdAiSettings);
        emit(listeners.htmlAiSettings);
        emit(listeners.wbAiSettings);
        emit(listeners.slidesAiSettings);
      });
    }
    return Promise.resolve();
  }

  function startAiStream(request) {
    var host = getHost();
    if (host && typeof host.aiStream === 'function') {
      return host.aiStream(request, function (chunk) {
        window.__KIYOVN_GENOFFICE_CLIENT__.pushAiChunk(chunk);
      });
    }
    setTimeout(function () {
      window.__KIYOVN_GENOFFICE_CLIENT__.pushAiChunk({
        requestId: request && request.requestId ? request.requestId : 'req',
        type: 'error',
        error: 'Chưa kết nối phiên KIYOVN AI.',
      });
    }, 10);
    return Promise.resolve();
  }

  function cancelAiStream(requestId) {
    var host = getHost();
    if (host && typeof host.aiStreamCancel === 'function') {
      return host.aiStreamCancel(requestId);
    }
    return Promise.resolve();
  }

  function pickLocalImageAsBase64() {
    return new Promise(function (resolve) {
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/png,image/jpeg,image/gif';
      input.style.display = 'none';
      document.body.appendChild(input);
      var settled = false;
      function finish(val) {
        if (settled) return;
        settled = true;
        input.remove();
        resolve(val);
      }
      input.addEventListener('change', function () {
        var file = input.files && input.files[0];
        if (!file) {
          finish(null);
          return;
        }
        var reader = new FileReader();
        reader.onload = function () {
          var dataUrl = typeof reader.result === 'string' ? reader.result : '';
          var comma = dataUrl.indexOf(',');
          var base64 = comma >= 0 ? dataUrl.slice(comma + 1) : '';
          var mime =
            file.type === 'image/jpeg' || file.type === 'image/gif' ? file.type : 'image/png';
          finish({
            base64: base64,
            mime: mime,
            name: file.name,
            path: file.name,
            url: dataUrl,
          });
        };
        reader.onerror = function () {
          finish(null);
        };
        reader.readAsDataURL(file);
      });
      input.addEventListener('cancel', function () {
        finish(null);
      });
      input.click();
    });
  }

  // Shared projectApi + aiNamingApi
  window.projectApi = createSafeBridge({
    resolveChat: function () {
      return Promise.resolve({ projectId: 'kiyovn', chatId: tabId || 'default', isNew: true });
    },
    appendChat: function () {
      return Promise.resolve({ ok: true });
    },
    loadChat: function () {
      return Promise.resolve([]);
    },
    rebindChat: function () {
      return Promise.resolve({ ok: true });
    },
    listChats: function () {
      return Promise.resolve([]);
    },
    deleteChat: function () {
      return Promise.resolve({ ok: true });
    },
  });

  window.aiNamingApi = createSafeBridge({
    suggestFileName: function () {
      return Promise.resolve(null);
    },
  });

  // -------------------------------------------------------------------------
  // 1. Docs Bridge (window.desktop)
  // -------------------------------------------------------------------------
  if (appName === 'docs') {
    window.desktop = createSafeBridge(
      {
        getLanguage: function () {
          return Promise.resolve('vi');
        },
        getSystemLocale: function () {
          return Promise.resolve('vi-VN');
        },
        onLanguageChanged: function (cb) {
          return addListener(listeners.docsLang, cb);
        },
        getTheme: function () {
          return Promise.resolve(getThemeValue());
        },
        onThemeChanged: function (cb) {
          return addListener(listeners.docsTheme, cb);
        },
        getDocumentTheme: function () {
          return Promise.resolve('light');
        },
        onDocumentThemeChanged: function (cb) {
          return addListener(listeners.docsDocTheme, cb);
        },
        getMeasurementUnit: function () {
          return Promise.resolve({ unit: 'cm', explicit: false });
        },
        setMeasurementUnit: function (unit) {
          return Promise.resolve({ unit: unit || 'cm', explicit: true });
        },
        getAutoSaveDefault: function () {
          return Promise.resolve({ on: false, updatedAt: 0 });
        },
        getAuthorName: function () {
          return Promise.resolve(getAuthorValue());
        },
        getAiPanelPrefs: function () {
          return Promise.resolve(Object.assign({}, DEFAULT_AI_PANEL_PREFS));
        },
        setAiPanelPrefs: function (patch) {
          return Promise.resolve(Object.assign({}, DEFAULT_AI_PANEL_PREFS, patch || {}, { openInNewDocs: false }));
        },
        zoteroAvailable: function () {
          return Promise.resolve(false);
        },
        docPasswordIntentRevision: function () {
          return Promise.resolve(0);
        },
        consumePendingOpenDocx: function () {
          var host = getHost();
          if (host && host.docs && typeof host.docs.consumePendingOpenDocx === 'function') {
            return host.docs.consumePendingOpenDocx();
          }
          return Promise.resolve(null);
        },
        consumeNewBlankDoc: function () {
          return Promise.resolve(false);
        },
        consumeAiDocContent: function () {
          return Promise.resolve(null);
        },
        consumeHeadlessExport: function () {
          return Promise.resolve(null);
        },
        saveDocx: function (filePath, data, auto) {
          var host = getHost();
          if (host && host.docs && typeof host.docs.saveDocx === 'function') {
            return host.docs.saveDocx(filePath, data, auto === true);
          }
          return Promise.resolve({ ok: true });
        },
        saveDocxNew: function (defaultName, data) {
          var host = getHost();
          if (host && host.docs && typeof host.docs.saveDocxNew === 'function') {
            return host.docs.saveDocxNew(defaultName, data);
          }
          return Promise.resolve({ ok: true, path: defaultName || 'Tai_lieu.docx' });
        },
        saveDocxAs: function (defaultName, data, sourcePath) {
          var host = getHost();
          if (host && host.docs && typeof host.docs.saveDocxAs === 'function') {
            return host.docs.saveDocxAs(defaultName, data, sourcePath);
          }
          return Promise.resolve({ ok: true, path: defaultName || 'Tai_lieu.docx' });
        },
        saveDocxTo: function (filePath, data) {
          var host = getHost();
          if (host && host.docs && typeof host.docs.saveDocx === 'function') {
            return host.docs.saveDocx(filePath, data, false).then(function (r) {
              return { ok: Boolean(r && r.ok), path: filePath, error: r && r.error };
            });
          }
          return Promise.resolve({ ok: true, path: filePath });
        },
        writeRecoveryCopy: function () {
          return Promise.resolve({ ok: true });
        },
        onMenuCommand: function (cb) {
          return addListener(listeners.docsMenu, cb);
        },
        pickImage: function () {
          return pickLocalImageAsBase64();
        },
        exportHtml: function (defaultName, html) {
          var host = getHost();
          if (host && typeof host.downloadText === 'function') {
            host.downloadText((defaultName || 'document') + '.html', html, 'text/html;charset=utf-8');
          }
          return Promise.resolve({ ok: true, path: (defaultName || 'document') + '.html' });
        },
        exportMarkdown: function (defaultName, markdown) {
          var host = getHost();
          if (host && typeof host.downloadText === 'function') {
            host.downloadText((defaultName || 'document') + '.md', markdown, 'text/markdown;charset=utf-8');
          }
          return Promise.resolve({ ok: true, path: (defaultName || 'document') + '.md' });
        },
        print: function () {
          window.print();
          return Promise.resolve({ ok: true });
        },
        spellIsMisspelled: function () {
          return false;
        },
        spellSuggestions: function () {
          return [];
        },
        spellLanguages: function () {
          return Promise.resolve({ active: [], available: [] });
        },
        fontMetrics: function () {
          return Promise.resolve(null);
        },
        fontAliases: function () {
          return Promise.resolve({});
        },
        getRecentFiles: function () {
          return Promise.resolve([]);
        },
        listTemplates: function () {
          return Promise.resolve([]);
        },
        listThemes: function () {
          return Promise.resolve([]);
        },
        listPrinters: function () {
          return Promise.resolve([]);
        },
        keyCatalog: function () {
          return Promise.resolve([]);
        },
        getKeyOverrides: function () {
          return Promise.resolve({});
        },
        getAiSettings: getAiSettingsValue,
        setAiSettings: setAiSettingsValue,
        onAiSettingsChanged: function (cb) {
          return addListener(listeners.docsAiSettings, cb);
        },
        aiGskStatus: function () {
          return Promise.resolve({ loggedIn: false });
        },
        aiStream: startAiStream,
        aiStreamCancel: cancelAiStream,
        onAiStream: function (cb) {
          return addListener(listeners.docsAiStream, cb);
        },
        detachedWindowCount: function () {
          return Promise.resolve(0);
        },
        getPathForFile: function (file) {
          return (file && file.name) || '';
        },
      },
      null,
    );
  }

  // -------------------------------------------------------------------------
  // 2. Sheets Bridge (window.desktopApi + window.nativeSpell)
  // -------------------------------------------------------------------------
  if (appName === 'sheets') {
    window.nativeSpell = {
      isWordMisspelled: function () {
        return false;
      },
      getWordSuggestions: function () {
        return [];
      },
    };
    window.desktopApi = createSafeBridge(
      {
        getLanguage: function () {
          return Promise.resolve('vi');
        },
        getNumberLocale: function () {
          return Promise.resolve('vi-VN');
        },
        onLanguageChanged: function (cb) {
          return addListener(listeners.sheetsLang, cb);
        },
        getTheme: function () {
          return Promise.resolve(getThemeValue());
        },
        onThemeChanged: function (cb) {
          return addListener(listeners.sheetsTheme, cb);
        },
        getDocumentTheme: function () {
          return Promise.resolve('light');
        },
        onDocumentThemeChanged: function (cb) {
          return addListener(listeners.sheetsDocTheme, cb);
        },
        getMeasurementUnit: function () {
          return Promise.resolve({ unit: 'cm', explicit: false });
        },
        getAutoSaveDefault: function () {
          return Promise.resolve({ on: false, updatedAt: 0 });
        },
        getCsvImportLimit: function () {
          return Promise.resolve(1048576);
        },
        getAiPanelPrefs: function () {
          return Promise.resolve(Object.assign({}, DEFAULT_AI_PANEL_PREFS));
        },
        setAiPanelPrefs: function (patch) {
          return Promise.resolve(Object.assign({}, DEFAULT_AI_PANEL_PREFS, patch || {}, { openInNewDocs: false }));
        },
        getUserDisplayName: function () {
          return Promise.resolve(getAuthorValue());
        },
        consumeNewBlankWorkbook: function () {
          return Promise.resolve(false);
        },
        hasQueuedWorkbook: function () {
          var host = getHost();
          if (host && host.sheets && typeof host.sheets.hasQueuedWorkbook === 'function') {
            return host.sheets.hasQueuedWorkbook();
          }
          return Promise.resolve(false);
        },
        selectWorkbook: function () {
          var host = getHost();
          if (host && host.sheets && typeof host.sheets.selectWorkbook === 'function') {
            return host.sheets.selectWorkbook();
          }
          return Promise.resolve(null);
        },
        reopenWorkbook: function (filePath) {
          var host = getHost();
          if (host && host.sheets && typeof host.sheets.reopenWorkbook === 'function') {
            return host.sheets.reopenWorkbook(filePath);
          }
          return Promise.resolve(null);
        },
        readWorkbookRange: function (request) {
          var host = getHost();
          if (host && host.sheets && typeof host.sheets.readWorkbookRange === 'function') {
            return host.sheets.readWorkbookRange(request);
          }
          return Promise.resolve({
            cells: [],
            rows: [],
            merges: [],
            hyperlinks: [],
            conditionalRules: [],
            autoFilter: null,
            autoFilterColumns: [],
            dataValidations: [],
            sheetProtection: null,
            rowBreaks: [],
            colBreaks: [],
            pageSetup: null,
            protectedRanges: [],
            indexedThroughRow: 0,
            indexingComplete: true,
            metadataReady: true,
          });
        },
        readWorkbookFormulas: function (request) {
          var host = getHost();
          if (host && host.sheets && typeof host.sheets.readWorkbookFormulas === 'function') {
            return host.sheets.readWorkbookFormulas(request);
          }
          return Promise.resolve({
            cells: [],
            sharedGroups: [],
            indexingComplete: true,
            truncated: false,
          });
        },
        readWorkbookRowOutline: function () {
          return Promise.resolve({ rows: [], indexingComplete: true });
        },
        findWorkbookCells: function (request) {
          var host = getHost();
          if (host && host.sheets && typeof host.sheets.findWorkbookCells === 'function') {
            return host.sheets.findWorkbookCells(request);
          }
          return Promise.resolve({ matches: [], complete: true, indexingComplete: true });
        },
        filterWorkbookRows: function () {
          return Promise.resolve({ ready: true });
        },
        recalcWorkbook: function () {
          return Promise.resolve({ cells: [] });
        },
        listExternalLinks: function () {
          return Promise.resolve({ links: [] });
        },
        listWorkbookConnections: function () {
          return Promise.resolve({ connections: [] });
        },
        readSlicerState: function () {
          return Promise.resolve([]);
        },
        readWorkbookRedactions: function () {
          return Promise.resolve({ sheets: [] });
        },
        readWorkbookQueries: function () {
          return Promise.resolve([]);
        },
        beginSaveEditsTransfer: function (request) {
          var host = getHost();
          if (host && host.sheets && typeof host.sheets.beginSaveEditsTransfer === 'function') {
            return host.sheets.beginSaveEditsTransfer(request);
          }
          return Promise.resolve();
        },
        sendSaveEditsChunk: function (request) {
          var host = getHost();
          if (host && host.sheets && typeof host.sheets.sendSaveEditsChunk === 'function') {
            return host.sheets.sendSaveEditsChunk(request);
          }
          return Promise.resolve();
        },
        abortSaveEditsTransfer: function (request) {
          var host = getHost();
          if (host && host.sheets && typeof host.sheets.abortSaveEditsTransfer === 'function') {
            return host.sheets.abortSaveEditsTransfer(request);
          }
          return Promise.resolve();
        },
        saveWorkbookEdits: function (request) {
          var host = getHost();
          if (host && host.sheets && typeof host.sheets.saveWorkbookEdits === 'function') {
            return host.sheets.saveWorkbookEdits(request);
          }
          return Promise.resolve({ canceled: true });
        },
        writeWorkbookRecovery: function () {
          return Promise.resolve({ ok: true });
        },
        exportCsv: function (request) {
          var host = getHost();
          if (host && typeof host.downloadText === 'function') {
            host.downloadText(
              (request && request.fileName) || 'sheet.csv',
              '\uFEFF' + ((request && request.content) || ''),
              'text/csv;charset=utf-8',
            );
          }
          return Promise.resolve({ canceled: false, path: (request && request.fileName) || 'sheet.csv' });
        },
        confirmCsvSave: function () {
          return Promise.resolve('csv');
        },
        printWorkbook: function () {
          window.print();
          return Promise.resolve({ ok: true });
        },
        listPrinters: function () {
          return Promise.resolve([]);
        },
        listWorkbookTabs: function () {
          return Promise.resolve({ tabs: [] });
        },
        closeWorkbook: function () {
          return Promise.resolve();
        },
        onMenuAction: function (cb) {
          return addListener(listeners.sheetsMenu, cb);
        },
        notifyPendingEdits: function (count) {
          var host = getHost();
          if (host && typeof host.setDirty === 'function') {
            host.setDirty(Number(count) > 0);
          }
        },
        getAiSettings: getAiSettingsValue,
        setAiSettings: setAiSettingsValue,
        onAiSettingsChanged: function (cb) {
          return addListener(listeners.sheetsAiSettings, cb);
        },
        aiGskStatus: function () {
          return Promise.resolve({ loggedIn: false });
        },
        aiStream: startAiStream,
        aiStreamCancel: cancelAiStream,
        onAiStream: function (cb) {
          return addListener(listeners.sheetsAiStream, cb);
        },
        getPathForFile: function (file) {
          return (file && file.name) || '';
        },
      },
      null,
    );
  }

  // -------------------------------------------------------------------------
  // 3. PDF Bridge (window.pdfApi)
  // -------------------------------------------------------------------------
  if (appName === 'pdf') {
    window.pdfApi = createSafeBridge(
      {
        consumePending: function () {
          var host = getHost();
          if (host && host.pdf && typeof host.pdf.consumePending === 'function') {
            return host.pdf.consumePending();
          }
          return Promise.resolve(null);
        },
        readFile: function (filePath) {
          var host = getHost();
          if (host && host.pdf && typeof host.pdf.readFile === 'function') {
            return host.pdf.readFile(filePath);
          }
          return Promise.resolve(new Uint8Array(0));
        },
        readFileChunk: function (filePath, start, end) {
          var host = getHost();
          if (host && host.pdf && typeof host.pdf.readFileChunk === 'function') {
            return host.pdf.readFileChunk(filePath, start, end);
          }
          return Promise.resolve({ data: new Uint8Array(0), fileSize: 0 });
        },
        save: function (request) {
          var host = getHost();
          if (host && host.pdf && typeof host.pdf.save === 'function') {
            return host.pdf.save(request);
          }
          return Promise.resolve({ ok: true });
        },
        isUntitled: function () {
          return Promise.resolve(false);
        },
        listEditFonts: function () {
          return Promise.resolve([]);
        },
        listFontFamilies: function () {
          return Promise.resolve(['Helvetica', 'Times-Roman', 'Courier']);
        },
        listPageImages: function () {
          return Promise.resolve([]);
        },
        listStaticFormFills: function () {
          return Promise.resolve([]);
        },
        listDigitalSignatures: function () {
          return Promise.resolve([]);
        },
        listSavedSignatures: function () {
          return Promise.resolve([]);
        },
        listPrinters: function () {
          return Promise.resolve([]);
        },
        getUsername: function () {
          return Promise.resolve(getAuthorValue());
        },
        getDefaultZoom: function () {
          return Promise.resolve('width');
        },
        setDirty: function (dirty) {
          var host = getHost();
          if (host && typeof host.setDirty === 'function') host.setDirty(Boolean(dirty));
        },
        onSaveAsRequest: function (cb) {
          return addListener(listeners.pdfSaveAs, cb);
        },
        onCloseSaveRequest: function (cb) {
          return addListener(listeners.pdfCloseSave, cb);
        },
        onPrintRequest: function (cb) {
          return addListener(listeners.pdfPrint, cb);
        },
        print: function () {
          window.print();
          return Promise.resolve({ ok: true });
        },
        printFile: function () {
          window.print();
          return Promise.resolve({ ok: true });
        },
        getLanguage: function () {
          return Promise.resolve('vi');
        },
        onLanguageChanged: function (cb) {
          return addListener(listeners.pdfLang, cb);
        },
        getTheme: function () {
          return Promise.resolve(getThemeValue());
        },
        onThemeChanged: function (cb) {
          return addListener(listeners.pdfTheme, cb);
        },
        getAiPanelPrefs: function () {
          return Promise.resolve(Object.assign({}, DEFAULT_AI_PANEL_PREFS));
        },
        setAiPanelPrefs: function (patch) {
          return Promise.resolve(Object.assign({}, DEFAULT_AI_PANEL_PREFS, patch || {}, { openInNewDocs: false }));
        },
        getAiSettings: getAiSettingsValue,
        setAiSettings: setAiSettingsValue,
        onAiSettingsChanged: function (cb) {
          return addListener(listeners.pdfAiSettings, cb);
        },
        gskStatus: function () {
          return Promise.resolve({ loggedIn: false });
        },
        aiStream: startAiStream,
        aiStreamCancel: cancelAiStream,
        onAiStream: function (cb) {
          return addListener(listeners.pdfAiStream, cb);
        },
      },
      null,
    );
  }

  // -------------------------------------------------------------------------
  // 4. Markdown Bridge (window.markdownApi)
  // -------------------------------------------------------------------------
  if (appName === 'markdown') {
    window.markdownApi = createSafeBridge(
      {
        consumePending: function () {
          var host = getHost();
          if (host && host.text && typeof host.text.consumePending === 'function') {
            return host.text.consumePending();
          }
          return Promise.resolve(null);
        },
        consumeHeadlessExport: function () {
          return Promise.resolve(null);
        },
        readFile: function (filePath) {
          var host = getHost();
          if (host && host.text && typeof host.text.readFile === 'function') {
            return host.text.readFile(filePath);
          }
          return Promise.resolve('');
        },
        save: function (request) {
          var host = getHost();
          if (host && host.text && typeof host.text.save === 'function') {
            return host.text.save(request);
          }
          return Promise.resolve({ ok: true, path: 'Ghi_chu.md' });
        },
        setDirty: function (dirty) {
          var host = getHost();
          if (host && typeof host.setDirty === 'function') host.setDirty(Boolean(dirty));
        },
        onSaveRequest: function (cb) {
          return addListener(listeners.mdSaveReq, cb);
        },
        onCloseSaveRequest: function (cb) {
          return addListener(listeners.mdCloseSave, cb);
        },
        pickImage: function () {
          return pickLocalImageAsBase64().then(function (r) {
            return r ? r.url : null;
          });
        },
        getMarkdownTheme: function () {
          return Promise.resolve('default');
        },
        setMarkdownTheme: function (theme) {
          return Promise.resolve(theme || 'default');
        },
        getMarkdownPageSize: function () {
          return Promise.resolve('fluid');
        },
        setMarkdownPageSize: function (size) {
          return Promise.resolve(size || 'fluid');
        },
        getImageHost: function () {
          return Promise.resolve(null);
        },
        resolveWikiLinks: function () {
          return Promise.resolve([]);
        },
        takeWikiFragment: function () {
          return Promise.resolve('');
        },
        listWikiNotes: function () {
          return Promise.resolve([]);
        },
        wikiHeads: function () {
          return Promise.resolve([]);
        },
        wikiBacklinks: function () {
          return Promise.resolve([]);
        },
        wikiTags: function () {
          return Promise.resolve([]);
        },
        wikiGraph: function () {
          return Promise.resolve({ nodes: [], edges: [], truncated: false, totalNotes: 0 });
        },
        getLanguage: function () {
          return Promise.resolve('vi');
        },
        onLanguageChanged: function (cb) {
          return addListener(listeners.mdLang, cb);
        },
        getTheme: function () {
          return Promise.resolve(getThemeValue());
        },
        onThemeChanged: function (cb) {
          return addListener(listeners.mdTheme, cb);
        },
        getDocumentTheme: function () {
          return Promise.resolve('light');
        },
        onDocumentThemeChanged: function (cb) {
          return addListener(listeners.mdDocTheme, cb);
        },
        getAutoSaveDefault: function () {
          return Promise.resolve({ on: false, updatedAt: 0 });
        },
        getAiPanelPrefs: function () {
          return Promise.resolve(Object.assign({}, DEFAULT_AI_PANEL_PREFS));
        },
        setAiPanelPrefs: function (patch) {
          return Promise.resolve(Object.assign({}, DEFAULT_AI_PANEL_PREFS, patch || {}, { openInNewDocs: false }));
        },
        getAiSettings: getAiSettingsValue,
        setAiSettings: setAiSettingsValue,
        onAiSettingsChanged: function (cb) {
          return addListener(listeners.mdAiSettings, cb);
        },
        aiGskStatus: function () {
          return Promise.resolve({ loggedIn: false });
        },
        aiStream: startAiStream,
        aiStreamCancel: cancelAiStream,
        onAiStream: function (cb) {
          return addListener(listeners.mdAiStream, cb);
        },
      },
      null,
    );
  }

  // -------------------------------------------------------------------------
  // 5. HTML Bridge (window.htmlApi)
  // -------------------------------------------------------------------------
  if (appName === 'html') {
    window.htmlApi = createSafeBridge(
      {
        consumePending: function () {
          var host = getHost();
          if (host && host.text && typeof host.text.consumePending === 'function') {
            return host.text.consumePending();
          }
          return Promise.resolve(null);
        },
        consumeHeadlessExport: function () {
          return Promise.resolve(null);
        },
        readFile: function (filePath) {
          var host = getHost();
          if (host && host.text && typeof host.text.readFile === 'function') {
            return host.text.readFile(filePath);
          }
          return Promise.resolve('');
        },
        getPreviewInfo: function () {
          return Promise.resolve({ url: appBasePath + '/genoffice/html-preview.html' });
        },
        updatePreview: function (html) {
          latestHtmlPreview = typeof html === 'string' ? html : '';
        },
        save: function (request) {
          var host = getHost();
          if (host && host.text && typeof host.text.save === 'function') {
            return host.text.save(request);
          }
          return Promise.resolve({ ok: true, path: 'Trang_web.html' });
        },
        setDirty: function (dirty) {
          var host = getHost();
          if (host && typeof host.setDirty === 'function') host.setDirty(Boolean(dirty));
        },
        onSaveRequest: function (cb) {
          return addListener(listeners.htmlSaveReq, cb);
        },
        onCloseSaveRequest: function (cb) {
          return addListener(listeners.htmlCloseSave, cb);
        },
        exportHtml: function (req) {
          var host = getHost();
          if (host && typeof host.downloadText === 'function') {
            host.downloadText(
              ((req && req.suggestedName) || 'page') + '.html',
              (req && req.html) || '',
              'text/html;charset=utf-8',
            );
          }
          return Promise.resolve({ ok: true, path: ((req && req.suggestedName) || 'page') + '.html' });
        },
        printHtml: function () {
          window.print();
          return Promise.resolve({ ok: true });
        },
        getLanguage: function () {
          return Promise.resolve('vi');
        },
        onLanguageChanged: function (cb) {
          return addListener(listeners.htmlLang, cb);
        },
        getTheme: function () {
          return Promise.resolve(getThemeValue());
        },
        onThemeChanged: function (cb) {
          return addListener(listeners.htmlTheme, cb);
        },
        getAutoSaveDefault: function () {
          return Promise.resolve({ on: false, updatedAt: 0 });
        },
        getAiPanelPrefs: function () {
          return Promise.resolve(Object.assign({}, DEFAULT_AI_PANEL_PREFS));
        },
        setAiPanelPrefs: function (patch) {
          return Promise.resolve(Object.assign({}, DEFAULT_AI_PANEL_PREFS, patch || {}, { openInNewDocs: false }));
        },
        getAiSettings: getAiSettingsValue,
        setAiSettings: setAiSettingsValue,
        onAiSettingsChanged: function (cb) {
          return addListener(listeners.htmlAiSettings, cb);
        },
        aiGskStatus: function () {
          return Promise.resolve({ loggedIn: false });
        },
        aiStream: startAiStream,
        aiStreamCancel: cancelAiStream,
        onAiStream: function (cb) {
          return addListener(listeners.htmlAiStream, cb);
        },
        getPathForFile: function (file) {
          return (file && file.name) || '';
        },
      },
      null,
    );
  }

  // -------------------------------------------------------------------------
  // 6. Whiteboard Bridge (window.whiteboard)
  // -------------------------------------------------------------------------
  if (appName === 'whiteboard') {
    window.whiteboard = createSafeBridge(
      {
        ai: createSafeBridge({
          getSettings: getAiSettingsValue,
          setSettings: setAiSettingsValue,
          getPanelPrefs: function () {
            return Promise.resolve(Object.assign({}, DEFAULT_AI_PANEL_PREFS));
          },
          setPanelSide: function (side) {
            return Promise.resolve(Object.assign({}, DEFAULT_AI_PANEL_PREFS, { side: side || 'right' }));
          },
          gskStatus: function () {
            return Promise.resolve({ loggedIn: false });
          },
          stream: startAiStream,
          cancel: cancelAiStream,
          onStream: function (cb) {
            return addListener(listeners.wbAiStream, cb);
          },
          onSettingsChanged: function (cb) {
            return addListener(listeners.wbAiSettings, cb);
          },
        }),
        load: function () {
          var host = getHost();
          if (host && host.whiteboard && typeof host.whiteboard.load === 'function') {
            return host.whiteboard.load();
          }
          return Promise.resolve({
            board: { format: 'genoffice-whiteboard', version: 1, title: 'Bang_trang', shapes: [] },
            dirty: false,
            path: 'Bang_trang.gwb',
            language: 'vi',
            theme: getThemeValue(),
          });
        },
        update: function (board, rev) {
          var host = getHost();
          if (host && host.whiteboard && typeof host.whiteboard.update === 'function') {
            host.whiteboard.update(board, rev);
          }
        },
        save: function (asCopy) {
          var host = getHost();
          if (host && host.whiteboard && typeof host.whiteboard.save === 'function') {
            return host.whiteboard.save(Boolean(asCopy));
          }
          return Promise.resolve(true);
        },
        autoSave: function () {
          var host = getHost();
          if (host && host.whiteboard && typeof host.whiteboard.autoSave === 'function') {
            return host.whiteboard.autoSave();
          }
          return Promise.resolve(true);
        },
        getAutoSaveDefault: function () {
          return Promise.resolve({ on: false, updatedAt: 0 });
        },
        onTheme: function (cb) {
          return addListener(listeners.wbTheme, cb);
        },
        onLanguage: function (cb) {
          return addListener(listeners.wbLang, cb);
        },
        onSaved: function (cb) {
          return addListener(listeners.wbSaved, cb);
        },
        onSaveRequested: function (cb) {
          return addListener(listeners.wbSaveReq, cb);
        },
        openLink: function (url) {
          if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
            window.open(url, '_blank', 'noopener,noreferrer');
          }
        },
        copiedObjects: function () {
          return Promise.resolve(undefined);
        },
      },
      null,
    );
  }

  // -------------------------------------------------------------------------
  // 7. Slides Bridge (window.slidesApi + window.desktop attachment subset)
  // -------------------------------------------------------------------------
  if (appName === 'slides') {
    var slidesRpcMapPromise = fetch(appBasePath + '/genoffice/slides-rpc-map.json')
      .then(function (r) {
        return r.ok ? r.json() : {};
      })
      .catch(function () {
        return {};
      });

    function callSlidesRpc(methodName, args) {
      var host = getHost();
      if (!host || !host.slides || typeof host.slides.rpc !== 'function') {
        return Promise.resolve(null);
      }
      return slidesRpcMapPromise.then(function (rpcMap) {
        var entry = rpcMap && rpcMap[methodName];
        if (!entry || !entry.channel) return null;
        return host.slides.rpc(entry.channel, entry.mode || 'invoke', args, function (events) {
          if (!Array.isArray(events)) return;
          for (var i = 0; i < events.length; i++) {
            var ev = events[i];
            if (ev && ev.channel) {
              window.__KIYOVN_GENOFFICE_CLIENT__.pushSlidesEvent(ev.channel, ev.args);
            }
          }
        });
      });
    }

    var slidesDirect = {
      getLanguage: function () {
        return Promise.resolve('vi');
      },
      onLanguageChanged: function (cb) {
        return addListener(listeners.slidesLang, cb);
      },
      getTheme: function () {
        return Promise.resolve(getThemeValue());
      },
      onThemeChanged: function (cb) {
        return addListener(listeners.slidesTheme, cb);
      },
      getMeasurementUnit: function () {
        return Promise.resolve({ unit: 'cm', explicit: false });
      },
      getAutoSaveDefault: function () {
        return Promise.resolve({ on: false, updatedAt: 0 });
      },
      getAiPanelPrefs: function () {
        return Promise.resolve(Object.assign({}, DEFAULT_AI_PANEL_PREFS));
      },
      setAiPanelPrefs: function (patch) {
        return Promise.resolve(Object.assign({}, DEFAULT_AI_PANEL_PREFS, patch || {}, { openInNewDocs: false }));
      },
      consumePendingOpen: function (fitWidthPx) {
        var host = getHost();
        if (host && host.slides && typeof host.slides.consumePendingOpen === 'function') {
          return host.slides.consumePendingOpen(fitWidthPx);
        }
        return Promise.resolve(null);
      },
      consumeHeadlessExport: function () {
        return Promise.resolve(null);
      },
      newBlank: function (fitWidthPx, size, grid) {
        var host = getHost();
        if (host && host.slides && typeof host.slides.newBlank === 'function') {
          return host.slides.newBlank(fitWidthPx, size, grid);
        }
        return callSlidesRpc('newBlank', [fitWidthPx, size, grid]);
      },
      save: function () {
        var host = getHost();
        if (host && host.slides && typeof host.slides.save === 'function') {
          return host.slides.save(false);
        }
        return callSlidesRpc('save', []);
      },
      saveAs: function (defaultName) {
        var host = getHost();
        if (host && host.slides && typeof host.slides.save === 'function') {
          return host.slides.save(true, defaultName);
        }
        return callSlidesRpc('saveAs', [defaultName]);
      },
      insertImage: function (slideIndex, fitWidthPx) {
        return pickLocalImageAsBase64().then(function (img) {
          if (!img || !img.base64) return null;
          var ext = img.mime === 'image/jpeg' ? 'jpg' : img.mime === 'image/gif' ? 'gif' : 'png';
          return callSlidesRpc('addImageBytes', [
            {
              slideIndex: slideIndex,
              base64: img.base64,
              ext: ext,
              xPx: 120,
              yPx: 100,
              wPx: 360,
              hPx: 240,
              fitWidthPx: fitWidthPx || 960,
            },
          ]);
        });
      },
      onOpened: function (cb) {
        return addListener(listeners.slidesOpened, cb);
      },
      onHistoryChanged: function (cb) {
        return addListener(listeners.slidesHistory, cb);
      },
      onDeckChanged: function (cb) {
        return addListener(listeners.slidesDeckChanged, cb);
      },
      onMenuCommand: function (cb) {
        return addListener(listeners.slidesMenu, cb);
      },
      onCloseSaveRequest: function (cb) {
        return addListener(listeners.slidesCloseSave, cb);
      },
      clipboardProbe: function () {
        return Promise.resolve(false);
      },
      hasSlideClipboard: function () {
        return Promise.resolve(false);
      },
      getRecentFiles: function () {
        return Promise.resolve([]);
      },
      listTemplates: function () {
        return Promise.resolve([]);
      },
      listPrinters: function () {
        return Promise.resolve([]);
      },
      listStyleTemplates: function () {
        return Promise.resolve([]);
      },
      fontCatalog: function () {
        return Promise.resolve([]);
      },
      fontMissing: function () {
        return Promise.resolve([]);
      },
      getAiSettings: getAiSettingsValue,
      setAiSettings: setAiSettingsValue,
      onAiSettingsChanged: function (cb) {
        return addListener(listeners.slidesAiSettings, cb);
      },
      aiGskStatus: function () {
        return Promise.resolve({ loggedIn: false });
      },
      gskStatus: function () {
        return Promise.resolve({ loggedIn: false });
      },
      aiStream: startAiStream,
      aiStreamCancel: cancelAiStream,
      onAiStream: function (cb) {
        return addListener(listeners.slidesAiStream, cb);
      },
    };

    window.slidesApi = new Proxy(slidesDirect, {
      get: function (target, prop) {
        if (prop in target) return target[prop];
        if (typeof prop !== 'string') return undefined;
        if (prop.length > 2 && prop.startsWith('on') && prop[2] === prop[2].toUpperCase()) {
          return function () {
            return createNoopUnsub();
          };
        }
        if (prop.startsWith('report') || prop.startsWith('setAutoSavePref')) {
          return function () {
            return undefined;
          };
        }
        // Forward every other slidesApi.* method straight to the real GenOffice Slides Node engine via RPC
        return function () {
          var args = Array.prototype.slice.call(arguments);
          return callSlidesRpc(prop, args);
        };
      },
    });

    // Attachment bridge expected by Slides renderer
    window.desktop = createSafeBridge({
      getPathForFile: function (file) {
        return (file && file.name) || '';
      },
    });
  }
})();
