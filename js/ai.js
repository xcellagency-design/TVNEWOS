/* The assistant: Google's Gemini, because its free plan needs no payment card.
   The key is typed in on the TV or phone and stays on the TV. Plain ES5. */
window.NEWOS_AI = (function () {
  'use strict';
  var API = 'https://generativelanguage.googleapis.com/v1beta/models';
  var RULES = 'You are the assistant on a TV home screen called NewOS. Your answer is read from a sofa: plain text, no ' +
    'markdown, at most 60 words. Reply only with JSON: {"say": "your answer", "do": []}. ' +
    'When the person asks the TV to do something, put it in "do", using only these: ' +
    '{"type":"task","text":"Call the bank"}, {"type":"timer","minutes":10}, ' +
    '{"type":"alarm","time":"07:00","repeat":"once|daily|weekdays|weekends"} with 24-hour time, ' +
    '{"type":"open","app":"exact name from the app list"}, {"type":"volume","level":0-100}, {"type":"sleep"}. ' +
    'Never claim to have done anything that is not in "do". You cannot see what is playing or search the web.';

  function call(method, url, key, body, done) {
    var x = new XMLHttpRequest();
    x.open(method, url, true);
    x.timeout = 45000;
    x.setRequestHeader('x-goog-api-key', key);
    if (body) { x.setRequestHeader('Content-Type', 'application/json'); }
    x.onload = function () {
      var data = null;
      try { data = JSON.parse(x.responseText); } catch (e) { data = null; }
      done(x.status, data);
    };
    x.onerror = x.ontimeout = function () { done(0, null); };
    x.send(body ? JSON.stringify(body) : null);
  }
  function trouble(status, data) {
    var why = data && data.error && data.error.message || '';
    if (!status) { return 'No answer. Check the internet and try again.'; }
    if (/api key/i.test(why) || status === 401 || status === 403) { return 'Google didn’t accept the key. Check it in Settings, AI assistant.'; }
    if (status === 429) { return 'The free limit is used up for now. Try again later.'; }
    return 'The assistant isn’t available right now. Try again later.';
  }
  function pickModel(key, done) {                  // names change over time, so ask which fast model is newest
    call('GET', API + '?pageSize=200', key, null, function (status, data) {
      var best = '', top = 0;
      (data && data.models || []).forEach(function (m) {
        var v = /^models\/(gemini-(\d+(?:\.\d+)?)-flash)$/.exec(m.name || '');
        if (v && parseFloat(v[2]) > top && (m.supportedGenerationMethods || []).indexOf('generateContent') >= 0) {
          top = parseFloat(v[2]); best = v[1];
        }
      });
      done(best);
    });
  }
  function read(data) {
    var c = data && data.candidates && data.candidates[0], parts = c && c.content && c.content.parts || [], out;
    var text = parts.filter(function (p) { return p.text && !p.thought; }).map(function (p) { return p.text; }).join('');
    if (!text) { return null; }
    try { out = JSON.parse(text); } catch (e) { return { say: text, actions: [] }; }
    if (!out || typeof out !== 'object') { return { say: String(out), actions: [] }; }
    return { say: typeof out.say === 'string' ? out.say : '', actions: Array.isArray(out['do']) ? out['do'].slice(0, 10) : [] };
  }
  /* talk is the conversation so far: [{who: 'user' or 'model', text}], the new question last.
     done(error, {say, actions}, model) */
  function ask(key, model, facts, talk, done) {
    function go(name, retry) {
      call('POST', API + '/' + name + ':generateContent', key, {
        systemInstruction: { parts: [{ text: RULES + '\n\n' + facts }] },
        contents: talk.map(function (t) { return { role: t.who, parts: [{ text: t.text }] }; }),
        generationConfig: { responseMimeType: 'application/json' }
      }, function (status, data) {
        if (status === 404 && retry) {
          pickModel(key, function (found) { if (found) { go(found, false); } else { done(trouble(404, null)); } });
          return;
        }
        var answer = status === 200 ? read(data) : null;
        if (answer) { done(null, answer, name); }
        else { done(status === 200 ? 'I can’t answer that one. Try asking another way.' : trouble(status, data)); }
      });
    }
    go(model || 'gemini-flash-latest', true);
  }
  return { ask: ask };
})();
