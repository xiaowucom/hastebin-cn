var fs = require('fs');
var crypto = require('crypto');

var winston = require('winston');

// For storing in files
// options[type] = file
// options[path] - Where to store
//
// 二开说明：文件存储现已支持按条目过期。每个粘贴以 JSON 信封保存：
//   { v: 1, data: <原文>, createdAt: <毫秒时间戳>, expiresAt: <毫秒时间戳，0 表示永久> }
// 读到已过期的条目时自动删除并按“不存在”处理；旧版纯文本文件仍能直接读取
// （当作永久有效），保证与老数据兼容。

var FileDocumentStore = function(options) {
  this.basePath = options.path || './data';
  this.expire = options.expire;
};

// Generate md5 of a string
FileDocumentStore.md5 = function(str) {
  var md5sum = crypto.createHash('md5');
  md5sum.update(str);
  return md5sum.digest('hex');
};

// Parse a stored file: new JSON envelope, or a legacy plain-text file.
FileDocumentStore.parseRecord = function(raw) {
  try {
    var rec = JSON.parse(raw);
    if (rec && typeof rec === 'object' && typeof rec.data === 'string') {
      return {
        data: rec.data,
        createdAt: rec.createdAt || 0,
        expiresAt: rec.expiresAt || 0
      };
    }
  } catch (e) {
    // Not JSON - treat the whole file as a legacy plain-text paste.
  }
  return { data: raw, createdAt: 0, expiresAt: 0 };
};

// Save data in a file, key as md5 - since we don't know what we could
// be passed here.
// expiresAt: epoch milliseconds, 0 (or omitted) means never expires.
// skipExpire: true for built-in static documents (e.g. about), never expire.
FileDocumentStore.prototype.set = function(key, data, callback, skipExpire, expiresAt) {
  try {
    var _this = this;
    var record = JSON.stringify({
      v: 1,
      data: data,
      createdAt: Date.now(),
      expiresAt: (!skipExpire && expiresAt) ? expiresAt : 0
    });
    fs.mkdir(this.basePath, '700', function() {
      var fn = _this.basePath + '/' + FileDocumentStore.md5(key);
      fs.writeFile(fn, record, 'utf8', function(err) {
        if (err) {
          callback(false);
        }
        else {
          callback(true);
        }
      });
    });
  } catch(err) {
    callback(false);
  }
};

// Get data from a file from key
FileDocumentStore.prototype.get = function(key, callback, skipExpire) {
  var _this = this;
  var fn = this.basePath + '/' + FileDocumentStore.md5(key);
  fs.readFile(fn, 'utf8', function(err, raw) {
    if (err) {
      callback(false);
    }
    else {
      var rec = FileDocumentStore.parseRecord(raw);
      if (!rec) {
        callback(false);
        return;
      }
      // Expired: remove the file and report it as missing.
      if (rec.expiresAt && !skipExpire && Date.now() > rec.expiresAt) {
        winston.verbose('document expired, removing', { key: key });
        fs.unlink(fn, function() {});
        callback(false);
        return;
      }
      callback(rec.data);
    }
  });
};

// Get metadata (creation / expiry time) for a key, or null if missing.
FileDocumentStore.prototype.getMeta = function(key, callback) {
  var fn = this.basePath + '/' + FileDocumentStore.md5(key);
  fs.readFile(fn, 'utf8', function(err, raw) {
    if (err) {
      callback(null);
      return;
    }
    var rec = FileDocumentStore.parseRecord(raw);
    if (!rec) {
      callback(null);
      return;
    }
    callback({ createdAt: rec.createdAt, expiresAt: rec.expiresAt });
  });
};

module.exports = FileDocumentStore;
