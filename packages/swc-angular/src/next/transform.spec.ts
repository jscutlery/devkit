import { describe, expect, it } from 'vitest';
import { transformAngular, type AngularTransformOptions } from './transform';

describe(transformAngular.name, () => {
  it('replaces templateUrl & styleUrls with imports', () => {
    expect(
      transform(
        `@Component({ selector: 'app', templateUrl: 'app.html', styleUrls: ['./a.css', './b.css'] })
class App {}`,
        {
          importStyles: true,
          styleInlineSuffix: true,
          templateRawSuffix: true,
        },
      ),
    ).toMatchInlineSnapshot(`
      "import { _ as _ts_decorate } from "@swc/helpers/_/_ts_decorate";
      import _jsc_template_0 from "./app.html?raw";
      import _jsc_style_1 from "./a.css?inline";
      import _jsc_style_2 from "./b.css?inline";
      class App {
      }
      App = _ts_decorate([Component({ selector: "app", template: _jsc_template_0, styles: [_jsc_style_1, _jsc_style_2] })], App);
      "
    `);
  });

  it('drops styles unless importStyles is enabled', () => {
    expect(
      transform(
        `@Component({ templateUrl: './app.html', styleUrl: './app.css' })
class App {}`,
      ),
    ).toMatchInlineSnapshot(`
      "import { _ as _ts_decorate } from "@swc/helpers/_/_ts_decorate";
      import _jsc_template_0 from "./app.html";
      class App {
      }
      App = _ts_decorate([Component({ template: _jsc_template_0, styles: [] })], App);
      "
    `);
  });

  it('adds decorators to signal inputs, models, outputs & queries', () => {
    expect(
      transform(
        `@Component({ template: '' })
class App {
  a = input<string>();
  b = input.required<string>({ alias: 'bAlias' });
  c = input(42, { transform: numberAttribute });
  m = model(0, { alias: 'mAlias' });
  o = output<void>({ alias: 'oAlias' });
  fo = outputFromObservable(o$);
  vc = viewChild.required<ElementRef>('ref');
  vcs = viewChildren(Child, { read: ElementRef });
  cc = contentChild(Child);
  ccs = contentChildren(Child, { descendants: true });
  static s = input();
  notSignal = compute();
}`,
      ),
    ).toMatchInlineSnapshot(`
      "import { _ as _ts_decorate } from "@swc/helpers/_/_ts_decorate";
      import * as _jsc_angular_core from "@angular/core";
      class App {
        a = input();
        b = input.required({ alias: "bAlias" });
        c = input(42, { transform: numberAttribute });
        m = model(0, { alias: "mAlias" });
        o = output({ alias: "oAlias" });
        fo = outputFromObservable(o$);
        vc = viewChild.required("ref");
        vcs = viewChildren(Child, { read: ElementRef });
        cc = contentChild(Child);
        ccs = contentChildren(Child, { descendants: true });
        static s = input();
        notSignal = compute();
      }
      _ts_decorate([_jsc_angular_core.Input({ isSignal: true })], App.prototype, "a", void 0);
      _ts_decorate([_jsc_angular_core.Input({ ...{ alias: "bAlias" }, isSignal: true, required: true })], App.prototype, "b", void 0);
      _ts_decorate([_jsc_angular_core.Input({ ...{ transform: numberAttribute }, isSignal: true })], App.prototype, "c", void 0);
      _ts_decorate([_jsc_angular_core.Input({ ...{ alias: "mAlias" }, isSignal: true }), _jsc_angular_core.Output("mAliasChange")], App.prototype, "m", void 0);
      _ts_decorate([_jsc_angular_core.Output("oAlias")], App.prototype, "o", void 0);
      _ts_decorate([_jsc_angular_core.Output()], App.prototype, "fo", void 0);
      _ts_decorate([_jsc_angular_core.ViewChild("ref", { isSignal: true, required: true })], App.prototype, "vc", void 0);
      _ts_decorate([_jsc_angular_core.ViewChildren(Child, { ...{ read: ElementRef }, isSignal: true })], App.prototype, "vcs", void 0);
      _ts_decorate([_jsc_angular_core.ContentChild(Child, { isSignal: true })], App.prototype, "cc", void 0);
      _ts_decorate([_jsc_angular_core.ContentChildren(Child, { ...{ descendants: true }, isSignal: true })], App.prototype, "ccs", void 0);
      App = _ts_decorate([Component({ template: "" })], App);
      "
    `);
  });

  it('leaves files without decorators untouched', () => {
    expect(transform(`class Store { a = input(); }`)).toMatchInlineSnapshot(`
      "class Store {
        a = input();
      }
      "
    `);
  });

  it('emits design:paramtypes that keep the imports', () => {
    expect(
      transform(
        `import { Dep } from './dep';
import * as ns from './ns';
@Injectable()
class Service {
  constructor(
    private dep: Dep,
    other: ns.Other,
    @Inject(TOKEN) value: string,
    n: number,
    flag?: boolean,
    list: string[] = [],
    fn: () => void,
    union: Dep | null,
    mixed: string | number,
  ) {}
}`,
        { module: 'commonjs' },
      ),
    ).toMatchInlineSnapshot(`
      ""use strict";
      Object.defineProperty(exports, "__esModule", { value: true });
      const _interop_require_wildcard = require("@swc/helpers/_/_interop_require_wildcard");
      const _ts_decorate = require("@swc/helpers/_/_ts_decorate");
      const _ts_param = require("@swc/helpers/_/_ts_param");
      const _dep = require("./dep");
      const _ns = /* #__PURE__ */ _interop_require_wildcard._(require("./ns"));
      function _jsc_metadata(k, v) {
        if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
      }
      class Service {
        dep;
        constructor(dep, other, value, n, flag, list = [], fn, union, mixed) {
          this.dep = dep;
        }
      }
      Service = _ts_decorate._([Injectable(), _jsc_metadata("design:paramtypes", [typeof _dep.Dep === "undefined" ? Object : _dep.Dep, typeof _ns === "undefined" ? Object : _ns.Other, String, Number, Boolean, Array, Function, typeof _dep.Dep === "undefined" ? Object : _dep.Dep, Object]), _ts_param._(2, Inject(TOKEN))], Service);
      "
    `);
  });

  it('assigns fields after parameter properties with useDefineForClassFields: false', () => {
    expect(
      transform(
        `@Component({ template: '' })
class App {
  value = this.dep.value;
  title = input.required<string>();
  constructor(private dep: Dep) {}
}`,
        { useDefineForClassFields: false },
      ),
    ).toMatchInlineSnapshot(`
      "import { _ as _ts_decorate } from "@swc/helpers/_/_ts_decorate";
      import * as _jsc_angular_core from "@angular/core";
      function _jsc_metadata(k, v) {
        if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
      }
      class App {
        constructor(dep) {
          this.dep = dep;
          this.value = this.dep.value;
          this.title = input.required();
        }
      }
      _ts_decorate([_jsc_angular_core.Input({ isSignal: true, required: true })], App.prototype, "title", void 0);
      App = _ts_decorate([Component({ template: "" }), _jsc_metadata("design:paramtypes", [typeof Dep === "undefined" ? Object : Dep])], App);
      "
    `);
  });

  it('maps the output back to the original source', () => {
    const source = `@Component({ templateUrl: './app.html' })
class App {
  title = input.required<string>();
}`;
    const { map } = transformAngular(source, 'app.ts');

    expect(map.sources).toEqual(['app.ts']);
    expect(map.sourcesContent).toEqual([source]);
  });

  it('throws on syntax errors', () => {
    expect(() => transformAngular('class {', 'broken.ts')).toThrow(
      /failed to transform broken\.ts/,
    );
  });
});

function transform(source: string, options?: AngularTransformOptions) {
  return transformAngular(source, 'app.component.ts', options).code;
}
