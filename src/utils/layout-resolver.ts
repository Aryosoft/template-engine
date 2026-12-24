import * as types from '../types';
import * as htmlParser from 'node-html-parser';
import { MiscHelper } from './misc-helper';

type TPageInfo = {
    isPartialPage: boolean,
    layoutName: string,
    body: string,
    sections: { [key: string]: string },
    codes: { [key: string]: string }
}
type TLayoutInfo = {
    documnt: htmlParser.HTMLElement,
    body: htmlParser.HTMLElement | null,
    sections: { [key: string]: htmlParser.HTMLElement },
    parent?: TLayoutInfo
}

const Tags = Object.freeze({
    /** <partial></partial> */
    partialTagName: 'partial',

    /** <partial layout="layout_name"></partial> */
    partialTagLayoutAttr: 'layout',

    /** <partial layout="layout_name"><body></body></partial> */
    partialBodyQuery: 'partial > body',

    /** <partial layout="layout_name"><code></code></partial> */
    partialCodeQuery: 'partial > code',

    /** <partial layout="layout_name"><section name="section_name"></section></partial> */
    partialSectionQuery: 'partial > section',
    partialSectionTagNameAttr: 'name',

    /**<render-body/>*/
    layoutRenderBodyTagName: 'render-body',

    /**<render-section name="section_name"/>*/
    layoutRenderSectionTagName: 'render-section',
    layoutRenderSectionNameAttr: 'name',
});

const Messages = Object.freeze({
    circularLayout: 'Circular layout reference',
    missingPartialLayoutAttr: `Missing the required attribute "${Tags.partialTagLayoutAttr}" on the ${Tags.partialTagName} tag.`,
    missingRenderBodyTag: `Missing required tag => <${Tags.layoutRenderBodyTagName}/>`,
});

/**
 * @internal
 * The LayoutResolver is for internal use within th package only
 */
export class LayoutResolver {
    constructor(private readonly loader: types.ITemplateLoader) { }

    private getPageInfo(template: string): TPageInfo {
        let dom = htmlParser.parse(template);
        let partial = dom.querySelector(Tags.partialTagName);
        let info: TPageInfo = { isPartialPage: Boolean(partial), layoutName: '', body: '', codes: {}, sections: {} };
        if (!info.isPartialPage) return info;
        info.layoutName = partial!.getAttribute(Tags.partialTagLayoutAttr) ?? '';
        if (MiscHelper.isEmptyString(info.layoutName)) throw new Error(Messages.missingPartialLayoutAttr);
        /*------------------------------------------------*/
        info.body = dom.querySelector(Tags.partialBodyQuery)?.innerHTML ?? '';

        dom.querySelectorAll(Tags.partialCodeQuery)
            .forEach((el, i) => {
                let key = i.toString().padStart(6, '0');
                info.codes[key] = el.innerHTML.trim();
            });

        dom.querySelectorAll(Tags.partialSectionQuery)
            .forEach(el => {
                let name = el.getAttribute(Tags.partialSectionTagNameAttr);
                if (!MiscHelper.isEmptyString(name))
                    info.sections[name!] = el.innerHTML.trim();
            });

        return info;
    }

    private startChain(filename?: string): Map<string, string> {
        const chain = new Map<string, string>();
        if (filename) this.visit(chain, filename);
        return chain;
    }

    private visit(chain: Map<string, string>, name: string): void {
        const key = name.trim().toLowerCase();
        if (chain.has(key)) {
            const path = [...chain.values(), name.trim()].join(' -> ');
            throw new Error(`${Messages.circularLayout}: ${path}`);
        }
        chain.set(key, name.trim());
    }

    private parseLayout(template: string): TLayoutInfo {
        let info: TLayoutInfo = { documnt: htmlParser.parse(template), body: null, sections: {} };

        info.body = info.documnt.querySelector(Tags.layoutRenderBodyTagName);
        if (!info.body) throw new Error(Messages.missingRenderBodyTag);

        info.documnt.querySelectorAll(Tags.layoutRenderSectionTagName)
            .forEach(el => {
                let name = el.getAttribute(Tags.layoutRenderSectionNameAttr);
                if (!MiscHelper.isEmptyString(name))
                    info.sections[name!] = el;
            });

        return info;
    }

    private getLayoutInfo(name: string, metadata: types.PlainObject, chain: Map<string, string>): TLayoutInfo {
        this.visit(chain, name);
        const template = this.loader.load(name, metadata);
        const page = this.getPageInfo(template);
        const info = this.parseLayout(template);
        if (page.isPartialPage) info.parent = this.getLayoutInfo(page.layoutName, metadata, chain);
        return info;
    }

    private async getLayoutInfoAsync(name: string, metadata: types.PlainObject, chain: Map<string, string>): Promise<TLayoutInfo> {
        this.visit(chain, name);
        const template = await this.loader.loadAsync(name, metadata);
        const page = this.getPageInfo(template);
        const info = this.parseLayout(template);
        if (page.isPartialPage) info.parent = await this.getLayoutInfoAsync(page.layoutName, metadata, chain);
        return info;
    }

    private merge2(page: TPageInfo, layout: TLayoutInfo, codes: string[]): string {
        let code = Object.keys(page.codes).map(key => page.codes[key]).join('\r\n').trim();
        if (!MiscHelper.isEmptyString(code)) codes.push(code);

        layout.body!.replaceWith(page.body);

        Object.keys(layout.sections)
            .forEach(name => {
                if (MiscHelper.isEmptyString(page.sections[name]))
                    layout.sections[name].remove();
                else
                    layout.sections[name].replaceWith(page.sections[name]);
            });

        return layout.parent
            ? this.merge2(this.getPageInfo(layout.documnt.outerHTML), layout.parent, codes)
            : layout.documnt.outerHTML;
    }

    private merge(page: TPageInfo, layout: TLayoutInfo): string {
        let codes: string[] = [];
        let finalMarkup = this.merge2(page, layout, codes);
        return `${codes.join('\r\n').trim()}\r\n${finalMarkup}`.trim();
    }

    public resolve(template: string, loaderModel: types.PlainObject, filename?: string): string {
        let page = this.getPageInfo(template);
        return page.isPartialPage
            ? this.merge(page, this.getLayoutInfo(page.layoutName, loaderModel, this.startChain(filename)))
            : template;
    }

    public resolveAsync(template: string, loaderModel: types.PlainObject, filename?: string): Promise<string> {
        let page = this.getPageInfo(template);
        return page.isPartialPage
            ? this.getLayoutInfoAsync(page.layoutName, loaderModel, this.startChain(filename)).then(layout => this.merge(page, layout))
            : Promise.resolve(template);
    }
}
