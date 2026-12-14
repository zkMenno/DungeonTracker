// Lint for the engine. The browser loads themes → classes → a pack → the engine as plain scripts sharing one global
// scope, so tools/build.js joins themes, classes and the engine into dist/lint/engine.js (PACK is its one name from a
// pack), and each pack is linted on its own with the engine's top-level names as globals (#523: the 1.4 MB engine
// once, not once per pack).
import globals from 'globals';
import { readFileSync } from 'node:fs';
// The engine's top-level names (declarations at the start of a line), for the packs. No build yet: none, so a pack
// using an engine name fails as undefined rather than passing unchecked.
let ENGINE_NAMES = [];
try { ENGINE_NAMES = [...readFileSync(new URL('./dist/lint/engine.js', import.meta.url), 'utf8').matchAll(/^(?:const|let|var|function\*?|async function|class) +([A-Za-z_$][\w$]*)/gm)].map(m => m[1]); } catch (_) {}
// Server hooks (server/pb_hooks/*.js) run in PocketBase's goja engine, not a browser or node: only these globals exist
// (taken from PocketBase v0.40.5's plugins/jsvm/binds.go and jsvm.go, plus every app hook, core/app.go On* with the first
// letter lower-cased, except onServe, which jsvm leaves out; #91). Moving PocketBase to a new minor version: check this list against its plugins/jsvm again.
const PB_GLOBALS = [
  '$apis', '$app', '$dbx', '$filepath', '$filesystem', '$http', '$dtDdb', '$mails', '$os', '$security', '$template', '__hooks',
  'routerAdd', 'routerUse', 'cronAdd', 'cronRemove', 'sleep', 'arrayOf', 'readerToString', 'toBytes', 'toString',
  'unmarshal', 'nullArray', 'nullBool', 'nullFloat', 'nullInt', 'nullObject', 'nullString', 'ApiError',
  'BadRequestError', 'ForbiddenError', 'InternalServerError', 'NotFoundError', 'TooManyRequestsError',
  'UnauthorizedError', 'ValidationError', 'AppleClientSecretCreateForm', 'RecordUpsertForm', 'TestEmailSendForm',
  'AutodateField', 'BoolField', 'DateField', 'EditorField', 'EmailField', 'Field', 'FieldsList', 'FileField',
  'GeoPointField', 'JSONField', 'NumberField', 'PasswordField', 'RelationField', 'SelectField', 'TextField',
  'URLField', 'Collection', 'Command', 'Context', 'Cookie', 'DateTime', 'DynamicModel', 'FormData', 'MailerMessage',
  'Middleware', 'Record', 'RequestInfo', 'SubscriptionMessage', 'Timezone', 'require', 'module', 'exports',
  'console'];
const PB_HOOKS = [
  'onBackupCreate', 'onBackupRestore', 'onBatchRequest', 'onBootstrap', 'onBootstrapClear',
  'onCollectionAfterCreateError', 'onCollectionAfterCreateSuccess', 'onCollectionAfterDeleteError',
  'onCollectionAfterDeleteSuccess', 'onCollectionAfterUpdateError', 'onCollectionAfterUpdateSuccess',
  'onCollectionCreate', 'onCollectionCreateExecute', 'onCollectionCreateRequest', 'onCollectionDelete',
  'onCollectionDeleteExecute', 'onCollectionDeleteRequest', 'onCollectionUpdate', 'onCollectionUpdateExecute',
  'onCollectionUpdateRequest', 'onCollectionValidate', 'onCollectionViewRequest', 'onCollectionsImportRequest',
  'onCollectionsListRequest', 'onFileDownloadRequest', 'onFileTokenRequest', 'onMailerRecordAuthAlertSend',
  'onMailerRecordEmailChangeSend', 'onMailerRecordOTPSend', 'onMailerRecordPasswordResetSend',
  'onMailerRecordVerificationSend', 'onMailerSend', 'onModelAfterCreateError', 'onModelAfterCreateSuccess',
  'onModelAfterDeleteError', 'onModelAfterDeleteSuccess', 'onModelAfterUpdateError', 'onModelAfterUpdateSuccess',
  'onModelCreate', 'onModelCreateExecute', 'onModelDelete', 'onModelDeleteExecute', 'onModelUpdate',
  'onModelUpdateExecute', 'onModelValidate', 'onRealtimeConnectRequest', 'onRealtimeMessageSend',
  'onRealtimeSubscribeRequest', 'onRecordAfterCreateError', 'onRecordAfterCreateSuccess', 'onRecordAfterDeleteError',
  'onRecordAfterDeleteSuccess', 'onRecordAfterUpdateError', 'onRecordAfterUpdateSuccess',
  'onRecordAuthRefreshRequest', 'onRecordAuthRequest', 'onRecordAuthWithOAuth2Request', 'onRecordAuthWithOTPRequest',
  'onRecordAuthWithPasswordRequest', 'onRecordConfirmEmailChangeRequest', 'onRecordConfirmPasswordResetRequest',
  'onRecordConfirmVerificationRequest', 'onRecordCreate', 'onRecordCreateExecute', 'onRecordCreateRequest',
  'onRecordDelete', 'onRecordDeleteExecute', 'onRecordDeleteRequest', 'onRecordEnrich',
  'onRecordRequestEmailChangeRequest', 'onRecordRequestOTPRequest', 'onRecordRequestPasswordResetRequest',
  'onRecordRequestVerificationRequest', 'onRecordUpdate', 'onRecordUpdateExecute', 'onRecordUpdateRequest',
  'onRecordValidate', 'onRecordViewRequest', 'onRecordsListRequest', 'onSettingsListRequest',
  'onSettingsReload', 'onSettingsUpdateRequest', 'onTerminate'];
const RULES = {
  'no-undef': 'error', 'no-redeclare': 'error', 'no-dupe-keys': 'error', 'no-unreachable': 'error', 'no-duplicate-case': 'error',
  'no-dupe-else-if': 'error', 'no-self-assign': 'error', 'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
  'no-empty': ['error', { allowEmptyCatch: true }], eqeqeq: ['error', 'smart']
};
export default [{
  files: ['dist/lint/*.js', 'web/*.js', 'tools/**/*.js', 'src/looks/*.js'],
  ignores: ['web/pocketbase.umd.js', 'web/three.min.js', 'web/qrcode.js', 'web/dm-foes*.js', 'web/index*.js'],   // dm-foes and index + their parts: linted joined, as dist/lint/dm-foes.js and dist/lint/index.js (tools/build.js). Vendored libraries (qrcode.js: qrcode-generator 1.4.4, MIT, Kazuhiko Arase)
  languageOptions: { ecmaVersion: 2023, sourceType: 'script', globals: { ...globals.browser, ...globals.node, PocketBase: 'readonly', THREE: 'readonly' } },
  rules: RULES
},
// the engine reads PACK, which the pack loaded before it defines
{ files: ['dist/lint/engine.js'], languageOptions: { globals: { PACK: 'readonly' } } },
// a pack only defines PACK (the engine reads it) and may call the engine's names from its functions
{ files: ['packs/*.js'],
  languageOptions: { ecmaVersion: 2023, sourceType: 'script', globals: Object.fromEntries(ENGINE_NAMES.map(n => [n, 'readonly'])) },
  rules: { ...RULES, 'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^(_|PACK$)' }] } },
// tests: code inside page.evaluate(() => …) runs in the sheet and uses its globals (S, D, cur…)
{ files: ['tools/**/*.js'], rules: { 'no-undef': 'off' } },
// An async check in waitForFunction returns on its first try, true or not, so the wait never waits (#303): use
// watch.poll (tools/test/web/watch.js) for checks that await
{ files: ['tools/test/**/*.js'], rules: { 'no-restricted-syntax': ['error', { selector: "CallExpression[callee.property.name='waitForFunction'] > :function[async=true]", message: 'waitForFunction does not wait for an async check (#303): use watch.poll' }] } },
// server hooks: the goja globals above and nothing else, so a typo in a rarely run path fails here, not live (#91)
{ files: ['server/pb_hooks/*.js'],
  languageOptions: { ecmaVersion: 2023, sourceType: 'script',
    globals: Object.fromEntries([...PB_GLOBALS, ...PB_HOOKS].map(n => [n, 'readonly'])) },
  rules: RULES }];
