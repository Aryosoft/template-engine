import { CompileModel, SyncRenderDelegate, AsyncRenderDelegate } from '../types';

type Entry<T> = {
    value: T;
    template: string;
    isFile: boolean;
    service: CompileModel['renderService'];
    metadata: CompileModel['templateLoadingMetaData'];
    expires: number;
};

class MemoryCache<T> {
    private readonly items = new Map<string, Entry<T>>();
    private cleanup?: NodeJS.Timeout;

    put(model: CompileModel, value: T): void {
        if (!model.cache) return;
        const { key, duration } = model.cache;
        this.items.set(key, {
            value,
            template: model.template.template,
            isFile: Boolean(model.template.isFile),
            service: model.renderService,
            metadata: model.templateLoadingMetaData,
            expires: duration < 1 ? Infinity : Date.now() + duration * 1000
        });
        if (duration >= 1 && !this.cleanup) {
            this.cleanup = setInterval(() => this.flush(), 20_000).unref();
        }
    }

    get(model: CompileModel): T | undefined {
        if (!model.cache) return;
        const item = this.items.get(model.cache.key);
        if (!item) return;
        if (item.expires <= Date.now()) {
            this.purge(model.cache.key);
            return;
        }
        // A renderer closes over the service and loader metadata supplied at compilation.
        if (item.template === model.template.template && item.isFile === Boolean(model.template.isFile)
            && item.service === model.renderService && item.metadata === model.templateLoadingMetaData) {
            return item.value;
        }
    }

    purge(key: string): void {
        this.items.delete(key);
        if (!this.items.size) this.stopCleanup();
    }

    purgeAll(): void {
        this.items.clear();
        this.stopCleanup();
    }

    private stopCleanup(): void {
        clearInterval(this.cleanup);
        this.cleanup = undefined;
    }

    private flush(): void {
        const now = Date.now();
        let pending = false;
        for (const [key, item] of this.items) {
            if (item.expires <= now) this.items.delete(key);
            else if (item.expires !== Infinity) pending = true;
        }
        if (!pending) this.stopCleanup();
    }
}

export class AsyncRenderCache extends MemoryCache<AsyncRenderDelegate> { }
export class SyncRenderCache extends MemoryCache<SyncRenderDelegate> { }
