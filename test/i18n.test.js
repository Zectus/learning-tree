const test = require('node:test');
const assert = require('node:assert/strict');
const {loadApp} = require('./harness');
const tick = () => new Promise(resolve=>setTimeout(resolve,0));
const el = (app,id) => app.document.getElementById(id);
function loadTree(app) { app.window.__tree=app.fixture('mini-tree.json'); app.ev('loadFromJSON(JSON.parse(__tree))'); }

test('browser language sets the initial interface unless a saved choice overrides it',()=>{
 for (const [browserLanguages, uiLanguage, expected, storageUnavailable] of [
  [['es-MX','en-US'],null,'es',false],
  [['en-GB','es'],null,'en',false],
  [['fr-FR','es-ES'],null,'es',false],
  [['de-DE'],null,'en',false],
  [[],null,'en',false],
  [['es-ES'],'en','en',false],
  [['en-US'],'es','es',false],
  [['es-ES'],null,'es',true],
 ]) {
  const app=loadApp({browserLanguages,uiLanguage,storageUnavailable});
  try {
   assert.equal(app.document.documentElement.lang,expected);
   assert.equal(el(app,'btn-my-trees').textContent,expected==='es'?'Mis árboles':'My Trees');
   if (!storageUnavailable && uiLanguage===null) {
    assert.equal(app.window.localStorage.getItem('tree-ui-language'),null);
    el(app,'menu-language').click();
    assert.equal(app.window.localStorage.getItem('tree-ui-language'),expected==='es'?'en':'es');
   }
  } finally {app.window.close();}
 }
});

test('saved language localizes the initial page and Account switches back without a reload',()=>{
 const app=loadApp({uiLanguage:'es'});
 try {
  assert.equal(app.document.documentElement.lang,'es');
  assert.equal(app.document.title,'Árbol de aprendizaje');
  assert.equal(el(app,'btn-my-trees').textContent,'Mis árboles');
  assert.equal(el(app,'btn-mode').textContent,'Estudiar');
  assert.equal(el(app,'menu-language').textContent,'English');
  assert.equal(el(app,'sv-notes-ta').placeholder,'Algo que quieras recordar sobre este tema…');
  el(app,'menu-language').click();
  assert.equal(app.document.documentElement.lang,'en');
  assert.equal(el(app,'btn-my-trees').textContent,'My Trees');
  assert.equal(app.window.localStorage.getItem('tree-ui-language'),'en');
 } finally {app.window.close();}
});

test('switching preserves user names, lessons, notes, sketches, answer state, and editable fields',()=>{
 const app=loadApp();
 try {
  loadTree(app);
  app.ev(`state.nodes.get(1).label='My Trees'; state.nodes.get(1).el.querySelector('.node-text').textContent='My Trees'; state.nodes.get(2)._notes='Sign in';
    state.nodes.get(2)._drawing=[{color:'red',points:[[1,2],[3,4]]}];
    openViewer(state.nodes.get(2)._sessionTxt,2); toggleNotesPanel();
    showSignedInPanel({username:'Continue',email:'me@example.com'});
    state.accountUser={uid:'test',username:'Continue',email:'me@example.com'}; updateAccountButton();
    libraryCache={saved:{name:'My Trees',data:buildTreeJSON(true),savedAt:Date.now()}}; renderLibraryGrid();`);
  app.document.querySelector('.q-opt').click();
  const question=app.document.querySelector('.q-card');
  const contents=el(app,'sv-body').querySelector('.sv-prose').textContent;
  const before=app.ev('JSON.stringify({tree:buildTreeJSON(true),notes:state.nodes.get(2)._notes,drawing:state.nodes.get(2)._drawing,answers:[...viewer.answers]})');
  el(app,'tree-topic-input').value='My Trees'; el(app,'tree-language-input').value='French';
  el(app,'account-email-input').value='user@example.com';
  app.ev("setUILanguage('es')");
  assert.equal(app.document.querySelector('.node-text').textContent,'My Trees');
  assert.equal(app.document.querySelector('.lc-name').textContent,'My Trees');
  assert.equal(el(app,'account-name-display').textContent,'Continue');
  assert.equal(el(app,'btn-account-menu').textContent,'Continue');
  assert.equal(el(app,'sv-body').querySelector('.sv-prose').textContent,contents);
  assert.equal(app.document.querySelector('.q-card'),question);
  assert.equal(el(app,'tree-topic-input').value,'My Trees');
  assert.equal(el(app,'tree-language-input').value,'French');
  assert.equal(el(app,'account-email-input').value,'user@example.com');
  assert.equal(before,app.ev('JSON.stringify({tree:buildTreeJSON(true),notes:state.nodes.get(2)._notes,drawing:state.nodes.get(2)._drawing,answers:[...viewer.answers]})'));
  assert.match(question.querySelector('.q-num').textContent,/Pregunta/);
  assert.match(question.querySelector('.q-feedback').textContent,/Correcto|Respuesta correcta/);
  app.ev("setUILanguage('en')");
  assert.match(question.querySelector('.q-num').textContent,/Question/);
  assert.equal(app.document.querySelector('.q-card'),question);
 } finally {app.window.close();}
});

test('English generation instructions preserve requested language and user content on the Spanish interface',()=>{
 const app=loadApp({uiLanguage:'es'});
 try {
  loadTree(app);
  app.ev(`state.topic='My original tree'; state.nodes.get(2).label='My Trees'; state.nodes.get(2).explanation='Do not translate this scope'; openLearnModal(2)`);
  let prompt=el(app,'prompt-box').value;
  assert.match(prompt,/You are producing a plain-text/);
  assert.match(prompt,/My Trees/); assert.match(prompt,/Do not translate this scope/);
  assert.match(prompt,/My original tree/); assert.match(prompt,/\[ANSWER: X\]/);
  assert.match(prompt,/=== SECTION N:/); assert.match(prompt,/type: function2d/);
  assert.match(prompt,/type: surface3d/); assert.match(prompt,/in English/);
  assert.match(app.ev("buildPrompt(2,'')"),/in Español/);
  app.ev("openTreeModal()");
  el(app,'tree-topic-input').value='My original topic';
  el(app,'tree-language-input').value='French';
  el(app,'tree-topic-input').dispatchEvent(new app.window.Event('input'));
  prompt=el(app,'tree-prompt-box').value;
  assert.match(prompt,/You are designing/); assert.match(prompt,/My original topic/);
  assert.match(prompt,/"nodes"/); assert.match(prompt,/"language": "French"/);
  app.ev("setTreeMode('file')");
  assert.match(el(app,'tree-file-prompt-box').value,/attached file/);
  app.ev("setUILanguage('en')");
  assert.match(el(app,'tree-prompt-box').value,/You are designing/);
  assert.equal(el(app,'tree-language-input').value,'French');
 } finally {app.window.close();}
});

test('dynamic errors, native dialogs, counts, status, metadata, and tooltips are translated',()=>{
 const app=loadApp({uiLanguage:'es'});
 try {
  loadTree(app);
  app.ev(`showToast('Saved changes to "My Trees".'); showAccountError(friendlyAuthError({code:'auth/wrong-password'}));
    libraryCache={saved:{name:'My Trees',data:buildTreeJSON(true),savedAt:Date.now()}}; renderLibraryGrid(); setMode('edit');`);
  assert.match(app.toasts().join(' '),/guardado.*My Trees/);
  assert.match(el(app,'account-error').textContent,/contraseña/);
  assert.match(app.document.querySelector('.lc-meta').textContent,/nodos/);
  assert.match(app.document.querySelectorAll('.lc-meta')[1].textContent,/ahora mismo/);
  assert.match(app.document.querySelector('.node-badge').textContent,/Bloqueado|Disponible|Completado/);
  assert.match(app.document.getElementById('node-editor-scope').placeholder,/Define exactamente/);
  app.ev("deleteLibraryEntry('saved')");
  assert.equal(el(app,'app-dialog-backdrop').classList.contains('open'),true);
  assert.equal(el(app,'app-dialog-message').textContent,'¿Eliminar «My Trees»? Esta acción no se puede deshacer.');
  assert.equal(el(app,'app-dialog-cancel').textContent,'Cancelar');
  assert.match(el(app,'app-dialog-hint').textContent,/Shift/);
  app.submitDialog(false);
  app.ev('openNodeEditor(2); startLink(2)');
  assert.equal(el(app,'mode-status-action').textContent,'Cancelar');
  app.ev(`state.nodes.get(2).label=''; deleteNodeTxt(2)`);
  assert.match(app.toasts().join(' '),/Tema sin título/);
  assert.equal(app.ev(`t('Copied fix prompt.')`),'Prompt de corrección copiado.');
  app.ev(`showToast('Loaded, but ignored: 2 repeated ids; 1 link that would form a loop.');`);
  assert.match(app.toasts().join(' '),/2 identificadores repetidos; 1 enlace que crearía un ciclo/);
 } finally {app.window.close();}
});

test('language switching works when storage is blocked',()=>{
 const app=loadApp({storageUnavailable:true});
 try {
  el(app,'menu-language').click();
  assert.equal(app.document.documentElement.lang,'es');
  assert.equal(el(app,'btn-my-trees').textContent,'Mis árboles');
 } finally {app.window.close();}
});
