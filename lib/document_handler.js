var winston = require('winston');
var Busboy = require('busboy');

// For handling serving stored documents
//
// 二开说明：
// 1. 新建粘贴可带有效期：客户端通过请求头 X-Paste-Expires 传秒数
//    （0 表示永久，最长 1 年），服务端换算成 expiresAt（毫秒时间戳）
//    交给存储层；读取时一并返回 expiresAt / createdAt 供前端展示。
// 2. 修：超大粘贴不再等整个请求体传完才报错，接收过程中一旦超过
//    maxLength 立即返回 400 并中断连接，避免无意义的大流量上传。

var DocumentHandler = function(options) {
  if (!options) {
    options = {};
  }
  this.keyLength = options.keyLength || DocumentHandler.defaultKeyLength;
  this.maxLength = options.maxLength; // none by default
  this.store = options.store;
  this.keyGenerator = options.keyGenerator;
};

DocumentHandler.defaultKeyLength = 10;

// Max lifetime of a paste in seconds (1 year).
DocumentHandler.maxExpireSeconds = 31536000;

// Parse the X-Paste-Expires header into an expiry timestamp (ms), 0 = never.
DocumentHandler.parseExpireHeader = function(request) {
  var secs = parseInt(request.headers['x-paste-expires'], 10);
  if (isNaN(secs) || secs <= 0) {
    return 0;
  }
  if (secs > DocumentHandler.maxExpireSeconds) {
    secs = DocumentHandler.maxExpireSeconds;
  }
  return Date.now() + secs * 1000;
};

// Handle retrieving a document
DocumentHandler.prototype.handleGet = function(key, response, skipExpire) {
  var _this = this;
  this.store.get(key, function(ret) {
    if (ret) {
      winston.verbose('retrieved document', { key: key });
      var done = function(meta) {
        var body = { data: ret, key: key };
        if (meta) {
          body.createdAt = meta.createdAt || 0;
          body.expiresAt = meta.expiresAt || 0;
        } else {
          body.createdAt = 0;
          body.expiresAt = 0;
        }
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify(body));
      };
      if (typeof _this.store.getMeta === 'function') {
        _this.store.getMeta(key, done);
      } else {
        done(null);
      }
    }
    else {
      winston.warn('document not found', { key: key });
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ message: 'Document not found.' }));
    }
  }, skipExpire);
};

// Handle retrieving the raw version of a document
DocumentHandler.prototype.handleRawGet = function(key, response, skipExpire) {
  this.store.get(key, function(ret) {
    if (ret) {
      winston.verbose('retrieved raw document', { key: key });
      response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      response.end(ret);
    }
    else {
      winston.warn('raw document not found', { key: key });
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ message: 'Document not found.' }));
    }
  }, skipExpire);
};

// Handle adding a new Document
DocumentHandler.prototype.handlePost = function (request, response) {
  var _this = this;
  var buffer = '';
  var cancelled = false;
  var expiresAt = DocumentHandler.parseExpireHeader(request);

  // Reply 400 once and stop receiving the upload body.
  var rejectTooLarge = function() {
    if (cancelled) { return; }
    cancelled = true;
    winston.warn('document >maxLength', { maxLength: _this.maxLength });
    try {
      response.writeHead(400, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({ message: 'Document exceeds maximum length.' })
      );
    } catch (e) { /* response already gone */ }
    try { request.destroy(); } catch (e) { /* ignore */ }
  };

  // What to do when done
  var onSuccess = function () {
    if (cancelled) { return; }
    // Check length
    if (_this.maxLength && buffer.length > _this.maxLength) {
      rejectTooLarge();
      return;
    }
    // And then save if we should
    _this.chooseKey(function (key) {
      _this.store.set(key, buffer, function (res) {
        if (res) {
          winston.verbose('added document', { key: key });
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ key: key, expiresAt: expiresAt }));
        }
        else {
          winston.verbose('error adding document');
          response.writeHead(500, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ message: 'Error adding document.' }));
        }
      }, false, expiresAt);
    });
  };

  // If we should, parse a form to grab the data
  var ct = request.headers['content-type'];
  if (ct && ct.split(';')[0] === 'multipart/form-data') {
    var busboy = new Busboy({ headers: request.headers });
    busboy.on('field', function (fieldname, val) {
      if (fieldname === 'data') {
        buffer = val;
      }
    });
    busboy.on('finish', function () {
      onSuccess();
    });
    request.pipe(busboy);
  // Otherwise, use our own and just grab flat data from POST body
  } else {
    request.on('data', function (data) {
      if (cancelled) { return; }
      buffer += data.toString();
      // Abort early instead of buffering an unbounded upload.
      if (_this.maxLength && buffer.length > _this.maxLength) {
        rejectTooLarge();
      }
    });
    request.on('end', function () {
      if (cancelled) { return; }
      onSuccess();
    });
    request.on('error', function (error) {
      winston.error('connection error: ' + error.message);
      if (cancelled) { return; }
      cancelled = true;
      try {
        response.writeHead(500, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ message: 'Connection error.' }));
      } catch (e) { /* response already gone */ }
    });
  }
};

// Keep choosing keys until one isn't taken
DocumentHandler.prototype.chooseKey = function(callback) {
  var key = this.acceptableKey();
  var _this = this;
  this.store.get(key, function(ret) {
    if (ret) {
      _this.chooseKey(callback);
    } else {
      callback(key);
    }
  });
};

DocumentHandler.prototype.acceptableKey = function() {
  return this.keyGenerator.createKey(this.keyLength);
};

module.exports = DocumentHandler;
