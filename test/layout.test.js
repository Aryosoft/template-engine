const test = require('node:test');
const assert = require('node:assert/strict');
const { Compiler, Engine, ConsoleLogger } = require('../dist');

const page = (name, body = '<render-body></render-body>') =>
    `<partial layout="${name}"><body>${body}</body></partial>`;

for (const asyncMode of [false, true]) {
    const mode = asyncMode ? 'async' : 'sync';
    function setup(files) {
        const loads = [];
        function load(name) {
            loads.push(name);
            if (loads.length > 12) throw Error('excessive loads');
            if (!(name in files)) throw Error('missing ' + name);
            return files[name];
        }
        const loader = { load, loadAsync: async name => load(name) };
        const engine = new Engine(new Compiler(loader, ConsoleLogger), loader);
        const render = async (template, isFile = true) => {
            const options = { template: { template, isFile } };
            return asyncMode ? engine.renderAsync(options) : engine.render(options);
        };
        return { render, loads };
    }

    test(mode + ' detects direct self-reference before reloading the file', async () => {
        const { render, loads } = setup({ A: page('A', 'text') });
        await assert.rejects(render('A'), /Circular layout reference.*A -> A/);
        assert.deepEqual(loads, ['A']);
    });

    test(mode + ' detects a cycle through the starting file', async () => {
        const { render, loads } = setup({ A: page('B', 'text'), B: page('C'), C: page('A') });
        await assert.rejects(render('A'), /Circular layout reference.*A -> B -> C -> A/);
        assert.deepEqual(loads, ['A', 'B', 'C']);
    });

    test(mode + ' detects repeated parents of inline pages ignoring case and spaces', async () => {
        const { render, loads } = setup({ A: page('B'), B: page(' a ') });
        await assert.rejects(render(page('A'), false), /Circular layout reference.*A -> B -> a/);
        assert.deepEqual(loads, ['A', 'B']);
    });

    test(mode + ' tracks the included file as its own layout root', async () => {
        const { render, loads } = setup({ home: '<%- include("widget") %>', widget: page('widget', 'text') });
        await assert.rejects(render('home'), /Circular layout reference.*widget -> widget/);
        assert.deepEqual(loads, ['home', 'widget']);
    });

    test(mode + ' still rejects a layout without a body placeholder', async () => {
        const { render } = setup({ root: '<main></main>' });
        await assert.rejects(render(page('root'), false), /Missing required tag/);
    });

    test(mode + ' shares valid parents across independent renders', async () => {
        const { render } = setup({ middle: page('root', '<div><render-body></render-body></div>'),
            root: '<main><render-body></render-body></main>' });
        assert.deepEqual(await Promise.all(['one', 'two'].map(body => render(page('middle', body), false))),
            ['<main><div>one</div></main>', '<main><div>two</div></main>']);
        await assert.rejects(render(page('unknown'), false), /missing unknown/);
    });
}
