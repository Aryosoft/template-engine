const test = require('node:test');
const assert = require('node:assert/strict');
const { Engine, Compiler, ConsoleLogger, TypeMismatchException } = require('../dist');

for (const asyncMode of [false, true]) {
    const mode = asyncMode ? 'async' : 'sync';
    function setup(load = () => { throw Error('unexpected load'); }) {
        const loader = { load, loadAsync: async (...args) => load(...args) };
        const engine = new Engine(new Compiler(loader, ConsoleLogger), loader);
        return {
            render: async (options, data) => asyncMode
                ? engine.renderAsync(options, data) : engine.render(options, data),
            cache: engine.cache
        };
    }

    test(mode + ' escapes values without dropping zero or false', async () => {
        const { render } = setup();
        const template = '<% for(const value of $model.values){ %>[<%= value %>]<% } %>';
        assert.equal(await render({ template: { template } },
            { values: [0, false, null, undefined, '<&'] }), '[0][false][][][&lt;&amp;]');
    });

    test(mode + ' passes services and loader metadata through nested includes', async () => {
        const meta = { tenant: 'demo' };
        const { render } = setup((name, context) => {
            assert.equal(context, meta);
            return name === 'a' ? '<%- include("b") %>' : '<%= $service.title %>';
        });
        assert.equal(await render({ template: { template: '<%- include("a") %>' },
            renderService: { title: 'correct' }, templateLoadingMetaData: meta }), 'correct');
    });

    test(mode + ' validates template before loading', async () => {
        let calls = 0;
        const { render } = setup(() => { calls++; return 'unused'; });
        await assert.rejects(render({ template: [] }), TypeMismatchException);
        await assert.rejects(render({ template: { template: 42, isFile: true } }), TypeMismatchException);
        assert.equal(calls, 0);
    });

    test(mode + ' cache respects context, expiry and purge', async t => {
        let now = 1000, loads = 0;
        t.mock.method(Date, 'now', () => now);
        const { render, cache } = setup((name, meta) =>
            name + ':' + meta.id + ':' + (++loads) + ':<%= $service.id %>:<%= $model.id %>');
        const options = { template: { template: 'page', isFile: true },
            renderService: { id: 'A' }, templateLoadingMetaData: { id: 'X' },
            cache: { key: '__proto__', duration: 1 } };
        const run = (id = 0) => render(options, { id });
        assert.equal(await run(1), 'page:X:1:A:1');
        assert.equal(await run(2), 'page:X:1:A:2');
        now += 1000;
        assert.equal(await run(3), 'page:X:2:A:3');
        options.renderService = { id: 'B' };
        assert.equal(await run(4), 'page:X:3:B:4');
        options.templateLoadingMetaData = { id: 'Y' };
        assert.equal(await run(5), 'page:Y:4:B:5');
        options.template.template = 'other';
        assert.equal(await run(6), 'other:Y:5:B:6');
        cache.purgeItem(options.cache.key);
        options.cache.duration = 0;
        assert.equal(await run(7), 'other:Y:6:B:7');
        now += 100000;
        assert.equal(await run(8), 'other:Y:6:B:8');
        cache.purgeEveryThings();
        assert.equal(await run(9), 'other:Y:7:B:9');
    });
}
