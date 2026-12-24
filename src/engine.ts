import { TypeHelper, MiscHelper } from './utils';
import { AsyncRenderCache, SyncRenderCache } from './utils/memory-cache';
import * as types from './types';

export class Engine implements types.IEngine {


    constructor(
        private readonly compiler: types.ICompiler,
        private readonly templateLoader: types.ITemplateLoader,
    ) { }

    compile(model: types.CompileModel): types.SyncRenderDelegate {
        this.validate(model);
        const cached = this._syncRenderCache.get(model);
        if (cached) return cached;
        const renderer = this.compiler.compile(this.getTemplate(model), this.getCompileOptions(model));
        this._syncRenderCache.put(model, renderer);
        return renderer;
    }

    async compileAsync(model: types.CompileModel): Promise<types.AsyncRenderDelegate> {
        this.validate(model);
        const cached = this._asyncRenderCache.get(model);
        if (cached) return cached;
        // Snapshot the options before awaiting the loader.
        const request = { ...model, template: { ...model.template }, cache: model.cache && { ...model.cache } };
        const template = await this.getTemplateAsync(request);
        const renderer = await this.compiler.compileAsync(template, this.getCompileOptions(request));
        this._asyncRenderCache.put(request, renderer);
        return renderer;
    }

    render(model: types.CompileModel, data?: types.PlainObject): string {
        return this.compile(model)(data);
    }

    renderAsync(model: types.CompileModel, data?: types.PlainObject): Promise<string> {
        return new Promise<string>((resolve, reject) => {
            this.compileAsync(model)
                .then(renderer => renderer(data).then(resolve).catch(reject))
                .catch(reject);
        });
    }

    cache: { purgeItem: (key: string) => void, purgeEveryThings: () => void } = Object.freeze({
        purgeItem: (key: string) => {
            this._asyncRenderCache.purge(key!);
            this._syncRenderCache.purge(key!);
        },
        purgeEveryThings: () => {
            this._asyncRenderCache.purgeAll();
            this._syncRenderCache.purgeAll();
        }
    });

    private readonly _asyncRenderCache: AsyncRenderCache = new AsyncRenderCache();
    private readonly _syncRenderCache: SyncRenderCache = new SyncRenderCache();

    private validate(model: types.CompileModel): void {
        if (model == null) throw new types.ArgumentNullException('model');
        if (!TypeHelper.isPlainObject(model))
            throw new types.TypeMismatchException('model', 'Plain Object');
        if (model.template == null) throw new types.ArgumentNullException('model.template');
        if (!TypeHelper.isPlainObject(model.template))
            throw new types.TypeMismatchException('model.template', 'Plain Object');
        if (model.template.template != null && typeof model.template.template !== 'string')
            throw new types.TypeMismatchException('model.template.template', 'string');
        if (MiscHelper.isEmptyString(model.template.template))
            throw new types.ArgumentNullException('model.template.template', 'Template content or template filename is required.');

        if (model.cache != null) {
            if (!TypeHelper.isPlainObject(model.cache))
                throw new types.TypeMismatchException('model.cache', 'Plain Object');
            if (model.cache.key != null && typeof model.cache.key !== 'string')
                throw new types.TypeMismatchException('model.cache.key', 'string');
            if (MiscHelper.isEmptyString(model.cache.key))
                throw new types.ArgumentNullException('model.cache.key', 'The cache.key is required.');
            if (!Number.isFinite(model.cache.duration))
                throw new types.TypeMismatchException('model.cache.duration', 'finite number');
        }
    }

    private getCompileOptions = (model: types.CompileModel): types.CompileOptions => ({
        renderService: model.renderService,
        loaderMetaData: model.templateLoadingMetaData,
        templateFilename: model.template.isFile ? model.template.template : undefined
    });
    //private getTemplateName = (model: types.CompileModel): string | undefined => model.template.isFile ? model.template.template : undefined;
    private getTemplate = (model: types.CompileModel): string => model.template.isFile ? this.templateLoader.load(model.template.template, model.templateLoadingMetaData ?? {}) : model.template.template;
    private getTemplateAsync = (model: types.CompileModel): Promise<string> => model.template.isFile ? this.templateLoader.loadAsync(model.template.template, model.templateLoadingMetaData ?? {}) : Promise.resolve(model.template.template);
}
