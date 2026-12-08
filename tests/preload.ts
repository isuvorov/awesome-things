// Tests never read the developer's ~/.config/awesome-things/config.json: a token or port in it
// would leak into assertions, and an unreadable one would make every test exit.
process.env.AWESOME_THINGS_CONFIG = '/nonexistent/awesome-things-test-config.json';

// Tests never reach a real Things Cloud account. Bun loads .env into every test run, and a shell
// with AWESOME_THINGS_BACKEND=cloud once sent api.test.ts's "Buy milk" to the real account.
// The AppleScript tests mock execute() and assume that backend; cloud tests inject a fake session.
process.env.AWESOME_THINGS_BACKEND = 'applescript';
delete process.env.AWESOME_THINGS_CLOUD_EMAIL;
delete process.env.AWESOME_THINGS_CLOUD_PASSWORD;
delete process.env.AWESOME_THINGS_CLOUD_CACHE;
