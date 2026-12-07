///// represents a single document

var HasteDocument = function() {
  this.locked = false;
};

// Escapes HTML tag characters
HasteDocument.prototype.htmlEscape = function(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/>/g, '&gt;')
    .replace(/</g, '&lt;')
    .replace(/"/g, '&quot;');
};

// Get this document from the server and lock it here
HasteDocument.prototype.load = function(key, callback, lang) {
  var _this = this;
  $.ajax('/documents/' + key, {
    type: 'get',
    dataType: 'json',
    success: function(res) {
      _this.locked = true;
      _this.key = key;
      _this.data = res.data;
      try {
        var high;
        if (lang === 'txt') {
          high = { value: _this.htmlEscape(res.data) };
        }
        else if (lang) {
          high = hljs.highlight(lang, res.data);
        }
        else {
          high = hljs.highlightAuto(res.data);
        }
      } catch(err) {
        // failed highlight, fall back on auto
        high = hljs.highlightAuto(res.data);
      }
      callback({
        value: high.value,
        key: key,
        language: high.language || lang,
        lineCount: res.data.split("\n").length,
        createdAt: res.createdAt || 0,
        expiresAt: res.expiresAt || 0
      });
    },
    error: function(err) {
      callback(false);
    }
  });
};

// Save this document to the server and lock it here
// expiresSeconds: 0 means never expires
HasteDocument.prototype.save = function(data, callback, expiresSeconds) {
  if (this.locked) {
    return false;
  }
  this.data = data;
  var _this = this;
  $.ajax('/documents', {
    type: 'post',
    data: data,
    dataType: 'json',
    contentType: 'application/json; charset=utf-8',
    headers: { 'X-Paste-Expires': String(expiresSeconds || 0) },
    success: function(res) {
      _this.locked = true;
      _this.key = res.key;
      var high = hljs.highlightAuto(data);
      callback(null, {
        value: high.value,
        key: res.key,
        language: high.language,
        lineCount: data.split("\n").length,
        expiresAt: res.expiresAt || 0
      });
    },
    error: function(res) {
      try {
        callback($.parseJSON(res.responseText));
      }
      catch (e) {
        callback({message: '保存失败，请稍后再试。'});
      }
    }
  });
};

///// copy helper: clipboard API with execCommand fallback,
///// so copying also works over plain HTTP where navigator.clipboard
///// is unavailable. Returns a Promise<boolean>.
function copyTextToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text).then(function() {
      return true;
    }).catch(function() {
      return copyTextFallback(text);
    });
  }
  return Promise.resolve(copyTextFallback(text));
}

function copyTextFallback(text) {
  try {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    var ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch (err) {
    return false;
  }
}

// Format an expiry timestamp (ms, 0 = never) as a short Chinese label.
function formatExpiryLabel(expiresAt) {
  if (!expiresAt) {
    return '永久有效';
  }
  var d = new Date(expiresAt);
  var pad = function(n) { return (n < 10 ? '0' : '') + n; };
  var dateStr = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
    + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  var remain = expiresAt - Date.now();
  var remainStr = '';
  if (remain > 0) {
    var days = Math.floor(remain / 86400000);
    var hours = Math.floor(remain / 3600000);
    var mins = Math.floor(remain / 60000);
    if (days > 0) {
      remainStr = '（剩余 ' + days + ' 天）';
    } else if (hours > 0) {
      remainStr = '（剩余 ' + hours + ' 小时）';
    } else {
      remainStr = '（剩余 ' + Math.max(mins, 1) + ' 分钟）';
    }
  }
  return '有效期至 ' + dateStr + remainStr;
}

///// represents the paste application

var Haste = function(appName, options) {
  this.appName = appName;
  this.$textarea = $('#pastebox-textarea');
  this.$box = $('#pastebox-pre');
  this.$code = $('#pastebox-pre > code');
  this.$linenos = $('#linenos');
  this.$expireRow = $('#expire-row');
  this.$expireSelect = $('#expire-select');
  this.$docMeta = $('#doc-meta');
  this.options = options;
  this.configureShortcuts();
  this.configureButtons();
};

// Set the page title - include the appName
Haste.prototype.setTitle = function(ext) {
  var title = ext ? this.appName + ' - ' + ext : this.appName;
  document.title = title;
};

// Show a message box
Haste.prototype.showMessage = function(msg, cls) {
  var msgBox = $('<li class="'+(cls || 'info')+'">'+msg+'</li>');
  $('#messages').prepend(msgBox);
  setTimeout(function() {
    msgBox.slideUp('fast', function() { $(this).remove(); });
  }, 3000);
};

// Show the light key
Haste.prototype.lightKey = function() {
  this.configureKey(['new', 'save']);
};

// Show the full key
Haste.prototype.fullKey = function() {
  this.configureKey(['new', 'copy-link', 'copy-text', 'download', 'duplicate', 'raw']);
};

// Set the key up for certain things to be enabled
Haste.prototype.configureKey = function(enable) {
  $('#actionbar .button').each(function() {
    var $this = $(this);

    for (var i = 0; i < enable.length; i++) {
      if ($this.prop('id') === enable[i] + '-button') {
        $this.addClass('enabled');
        return true;
      }
    }
    $this.removeClass('enabled');
  });
};

// Show the expiry picker (edit mode), hide the saved-doc meta line
Haste.prototype.showEditMeta = function() {
  this.$docMeta.hide();
  this.$expireRow.show();
};

// Show the saved-doc expiry info (view mode), hide the expiry picker
Haste.prototype.showViewMeta = function(expiresAt) {
  this.$expireRow.hide();
  this.$docMeta.text(formatExpiryLabel(expiresAt)).show();
};

// Remove the current document (if there is one)
// and set up for a new one
Haste.prototype.newDocument = function(hideHistory) {
  this.$box.hide();
  this.doc = new HasteDocument();
  if (!hideHistory) {
    window.history.pushState(null, this.appName, '/');
  }
  this.setTitle();
  this.lightKey();
  this.showEditMeta();
  this.$textarea.val('').show('fast', function() {
    this.focus();
  });
  this.removeLineNumbers();
};

// Map of common extensions
// Note: this list does not need to include anything that IS its extension,
// due to the behavior of lookupTypeByExtension and lookupExtensionByType
// Note: optimized for lookupTypeByExtension
Haste.extensionMap = {
  rb: 'ruby', py: 'python', pl: 'perl', php: 'php', scala: 'scala', go: 'go',
  xml: 'xml', html: 'xml', htm: 'xml', css: 'css', js: 'javascript', vbs: 'vbscript',
  lua: 'lua', pas: 'delphi', java: 'java', cpp: 'cpp', cc: 'cpp', m: 'objectivec',
  vala: 'vala', cs: 'cs', sql: 'sql', sm: 'smalltalk', lisp: 'lisp', ini: 'ini',
  diff: 'diff', bash: 'bash', sh: 'bash', tex: 'tex', erl: 'erlang', hs: 'haskell',
  md: 'markdown', txt: '', coffee: 'coffee', json: 'javascript'
};

// Look up the extension preferred for a type
// If not found, return the type itself - which we'll place as the extension
Haste.prototype.lookupExtensionByType = function(type) {
  for (var key in Haste.extensionMap) {
    if (Haste.extensionMap[key] === type) return key;
  }
  return type;
};

// Look up the type for a given extension
// If not found, return the extension - which we'll attempt to use as the type
Haste.prototype.lookupTypeByExtension = function(ext) {
  return Haste.extensionMap[ext] || ext;
};

// Add line numbers to the document
// For the specified number of lines
Haste.prototype.addLineNumbers = function(lineCount) {
  var h = '';
  for (var i = 0; i < lineCount; i++) {
    h += (i + 1).toString() + '<br/>';
  }
  $('#linenos').html(h);
};

// Remove the line numbers
Haste.prototype.removeLineNumbers = function() {
  $('#linenos').html('&gt;');
};

// Load a document and show it
Haste.prototype.loadDocument = function(key) {
  // Split the key up
  var parts = key.split('.', 2);
  // Ask for what we want
  var _this = this;
  _this.doc = new HasteDocument();
  // Hide the editor immediately: the textarea is visible by default in the
  // HTML (see index.html note), so hide it before the AJAX round trip to
  // avoid flashing the empty editor on paste pages.
  _this.$textarea.hide();
  _this.doc.load(parts[0], function(ret) {
    if (ret) {
      _this.$code.html(ret.value);
      _this.setTitle(ret.key);
      _this.fullKey();
      _this.showViewMeta(ret.expiresAt);
      _this.$textarea.val('').hide();
      _this.$box.show().focus();
      _this.addLineNumbers(ret.lineCount);
    }
    else {
      _this.showMessage('找不到这条粘贴，可能已被删除或已过期。', 'error');
      _this.newDocument();
    }
  }, this.lookupTypeByExtension(parts[1]));
};

// Duplicate the current document - only if locked
Haste.prototype.duplicateDocument = function() {
  if (this.doc.locked) {
    var currentData = this.doc.data;
    this.newDocument();
    this.$textarea.val(currentData);
  }
};

// Copy the share link of the current document
Haste.prototype.copyLink = function() {
  var _this = this;
  if (!this.doc.locked) { return; }
  copyTextToClipboard(window.location.href).then(function(ok) {
    _this.showMessage(ok ? '链接已复制，快去分享吧。' : '复制失败，请手动复制地址栏链接。', ok ? 'info' : 'error');
  });
};

// Copy the full text of the current document
Haste.prototype.copyFullText = function() {
  var _this = this;
  if (!this.doc.locked) { return; }
  copyTextToClipboard(this.doc.data || '').then(function(ok) {
    _this.showMessage(ok ? '全文已复制。' : '复制失败，请手动选择复制。', ok ? 'info' : 'error');
  });
};

// Download the current document as a .txt file
Haste.prototype.downloadDocument = function() {
  if (!this.doc.locked) { return; }
  var blob = new Blob([this.doc.data || ''], { type: 'text/plain;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'paste-' + this.doc.key + '.txt';
  document.body.appendChild(a);
  a.click();
  setTimeout(function() {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 100);
  this.showMessage('已开始下载。');
};

// Lock the current document
Haste.prototype.lockDocument = function() {
  var _this = this;
  var expiresSeconds = parseInt(this.$expireSelect.val(), 10) || 0;
  this.doc.save(this.$textarea.val(), function(err, ret) {
    if (err) {
      _this.showMessage(err.message, 'error');
    }
    else if (ret) {
      _this.$code.html(ret.value);
      _this.setTitle(ret.key);
      var file = '/' + ret.key;
      if (ret.language) {
        file += '.' + _this.lookupExtensionByType(ret.language);
      }
      window.history.pushState(null, _this.appName + '-' + ret.key, file);
      _this.fullKey();
      _this.showViewMeta(ret.expiresAt);
      _this.$textarea.val('').hide();
      _this.$box.show().focus();
      _this.addLineNumbers(ret.lineCount);
    }
  }, expiresSeconds);
};

Haste.prototype.configureButtons = function() {
  var _this = this;
  this.buttons = [
    {
      $where: $('#save-button'),
      label: '保存',
      shortcutDescription: 'Ctrl+S / Cmd+S',
      shortcut: function(evt) {
        return (evt.ctrlKey || evt.metaKey) && (evt.keyCode === 83);
      },
      action: function() {
        if (_this.$textarea.val().replace(/^\s+|\s+$/g, '') !== '') {
          _this.lockDocument();
        }
      }
    },
    {
      $where: $('#new-button'),
      label: '新建',
      shortcut: function(evt) {
        return (evt.ctrlKey || evt.metaKey) && evt.keyCode === 78
      },
      shortcutDescription: 'Ctrl+N / Cmd+N',
      action: function() {
        _this.newDocument(!_this.doc.key);
      }
    },
    {
      $where: $('#copy-link-button'),
      label: '复制链接',
      action: function() {
        _this.copyLink();
      }
    },
    {
      $where: $('#copy-text-button'),
      label: '复制全文',
      action: function() {
        _this.copyFullText();
      }
    },
    {
      $where: $('#download-button'),
      label: '下载',
      action: function() {
        _this.downloadDocument();
      }
    },
    {
      $where: $('#duplicate-button'),
      label: '复制并编辑',
      shortcut: function(evt) {
        return _this.doc.locked && (evt.ctrlKey || evt.metaKey) && evt.keyCode === 69;
      },
      shortcutDescription: 'Ctrl+E / Cmd+E',
      action: function() {
        _this.duplicateDocument();
      }
    },
    {
      $where: $('#raw-button'),
      label: '原文',
      shortcut: function(evt) {
        return (evt.ctrlKey || evt.metaKey) && evt.keyCode === 68;
      },
      shortcutDescription: 'Ctrl+D / Cmd+D',
      action: function() {
        window.location.href = '/raw/' + _this.doc.key;
      }
    }
  ];
  for (var i = 0; i < this.buttons.length; i++) {
    this.configureButton(this.buttons[i]);
  }
};

Haste.prototype.configureButton = function(options) {
  // Handle the click action
  options.$where.click(function(evt) {
    evt.preventDefault();
    if (!options.clickDisabled && $(this).hasClass('enabled')) {
      options.action();
    }
  });
  // Show the label
  options.$where.mouseenter(function(evt) {
    $('#actionbar .tooltip-label').text(options.label);
    $('#actionbar .tooltip-shortcut').text(options.shortcutDescription || '');
    $('#actionbar .tooltip').show();
  });
  // Hide the label
  options.$where.mouseleave(function(evt) {
    $('#actionbar .tooltip').hide();
  });
};

// Configure keyboard shortcuts for the textarea
Haste.prototype.configureShortcuts = function() {
  var _this = this;
  $(document.body).keydown(function(evt) {
    var button;
    for (var i = 0 ; i < _this.buttons.length; i++) {
      button = _this.buttons[i];
      if (button.shortcut && button.shortcut(evt)) {
        evt.preventDefault();
        button.action();
        return;
      }
    }
  });
};

///// Tab behavior in the textarea - 2 spaces per tab
$(function() {

  $('#pastebox-textarea').keydown(function(evt) {
    if (evt.keyCode === 9) {
      evt.preventDefault();
      var myValue = '  ';
      // http://stackoverflow.com/questions/946534/insert-text-into-textarea-with-jquery
      // For browsers like Internet Explorer
      if (document.selection) {
        this.focus();
        sel = document.selection.createRange();
        sel.text = myValue;
        this.focus();
      }
      // Mozilla and Webkit
      else if (this.selectionStart || this.selectionStart == '0') {
        var startPos = this.selectionStart;
        var endPos = this.selectionEnd;
        var scrollTop = this.scrollTop;
        this.value = this.value.substring(0, startPos) + myValue +
          this.value.substring(endPos,this.value.length);
        this.focus();
        this.selectionStart = startPos + myValue.length;
        this.selectionEnd = startPos + myValue.length;
        this.scrollTop = scrollTop;
      }
      else {
        this.value += myValue;
        this.focus();
      }
    }
  });

});
