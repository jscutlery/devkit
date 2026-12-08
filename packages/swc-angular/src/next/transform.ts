import remapping from '@ampproject/remapping';
import MagicString from 'magic-string';
import {
  langFromPath,
  parseSync,
  transformSync,
  walk,
  type Argument,
  type Class,
  type Decorator,
  type Expression,
  type Node,
  type ObjectExpression,
  type PropertyDefinition,
  type PropertyKey,
  type SourceMap,
  type StringLiteral,
  type TSType,
  type TSQualifiedNameLeft,
  type TSTypeName,
} from '@swc-next/core';

export interface AngularTransformOptions {
  /**
   * Import styles from `styleUrl`/`styleUrls` instead of dropping them.
   */
  importStyles?: boolean;
  /**
   * Add `?inline` to style imports (Vite).
   */
  styleInlineSuffix?: boolean;
  /**
   * Add `?raw` to template imports (Vite).
   */
  templateRawSuffix?: boolean;
  /**
   * Set to `false` to match TypeScript's `useDefineForClassFields: false`
   * (the Angular CLI default).
   */
  useDefineForClassFields?: boolean;
  /**
   * Output module format.
   * @default 'preserve'
   */
  module?: 'commonjs' | 'preserve';
}

export interface AngularTransformOutput {
  code: string;
  map: SourceMap;
}

const ANGULAR_CORE = '_jsc_angular_core';
const METADATA_HELPER = '_jsc_metadata';

/**
 * Transform an Angular TypeScript file for JIT (tests) with SWC Next.
 *
 * SWC Next cannot load Wasm plugins, so what `@jscutlery/swc-angular-plugin`
 * does is done on the source before handing it to SWC Next:
 * `templateUrl`/`styleUrl(s)` become imports, and signal-based APIs
 * (`input()`, `model()`, `output()`, `viewChild()`...) get the decorators that
 * Angular's JIT compiler needs.
 */
export function transformAngular(
  source: string,
  filename: string,
  options: AngularTransformOptions = {},
): AngularTransformOutput {
  const prepass = angularPrepass(source, filename, options);

  const output = transformSync(prepass?.code ?? source, {
    filename,
    sourceMap: true,
    transformer: {
      target: ['last 2 chrome versions'],
      /* zone.js can't patch native async/await. */
      features: { 'async-to-generator': true },
      module: options.module ?? 'preserve',
      /* `design:paramtypes` is emitted by `angularPrepass` instead.
       * Cf. https://github.com/swc-project/swc-next/issues/1913 */
      decorators: { version: 'legacy', metadata: false },
      assumptions: {
        setPublicClassFields: options.useDefineForClassFields === false,
      },
    },
  });

  const errors = output.diagnostics.filter(
    (diagnostic) => diagnostic.severity === 'error',
  );
  if (errors.length > 0) {
    throw new Error(
      `@jscutlery/swc-angular/next: failed to transform ${filename}\n${errors
        .map((error) => error.message)
        .join('\n')}`,
    );
  }

  /* Always set when `sourceMap` is enabled. */
  const map = output.map as SourceMap;
  if (!prepass) {
    return { code: output.code, map };
  }

  /* Map back through the pre-pass edits to the original source. */
  const remapped = remapping(
    [JSON.stringify(map), prepass.map.toString()],
    () => null,
  );
  return { code: output.code, map: JSON.parse(remapped.toString()) };
}

function angularPrepass(
  source: string,
  filename: string,
  options: AngularTransformOptions,
) {
  /* No decorators, nothing to do (e.g. Angular's partially compiled FESM bundles). */
  if (!source.includes('@')) {
    return null;
  }

  const { program } = parseSync(source, {
    lang: langFromPath(filename) ?? 'ts',
    errorRecovery: true,
  });

  const s = new MagicString(source);
  const imports: { name: string; path: string }[] = [];
  let uniqueId = 0;
  let hasDecorators = false;
  let needsAngularCore = false;
  let needsMetadataHelper = false;

  const text = (node: { start: number; end: number }) =>
    source.slice(node.start, node.end);
  const nextVarName = (name: string) => `_jsc_${name}_${uniqueId++}`;

  walk<typeof program, unknown, Node>(program, {
    Decorator(decorator) {
      hasDecorators = true;
      rewriteComponentUrls(decorator);
    },
  });

  /* Files without decorators were already compiled (e.g. Angular libraries). */
  if (hasDecorators) {
    walk<typeof program, unknown, Node>(program, {
      Class(cls) {
        if (cls.decorators.length > 0) {
          emitParamTypes(cls);
        }
        for (const member of cls.body.body) {
          if (member.type === 'PropertyDefinition' && !member.static) {
            decorateSignalProp(member);
          }
        }
      },
    });
  }

  if (!s.hasChanged()) {
    return null;
  }

  let header = '';
  if (needsAngularCore) {
    header += `import * as ${ANGULAR_CORE} from "@angular/core";\n`;
  }
  for (const { name, path } of imports) {
    header += `import ${name} from ${JSON.stringify(path)};\n`;
  }
  if (needsMetadataHelper) {
    /* Same guard as TypeScript's `__metadata` helper: no-op without `reflect-metadata`. */
    header += `function ${METADATA_HELPER}(k, v) { if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v); }\n`;
  }
  s.prepend(header);

  return {
    code: s.toString(),
    map: s.generateMap({ source: filename, includeContent: true, hires: true }),
  };

  /**
   * `@Component({templateUrl, styleUrl, styleUrls})` -> `@Component({template, styles})`
   * with the files imported.
   */
  function rewriteComponentUrls(decorator: Decorator) {
    const call = decorator.expression;
    if (
      call.type !== 'CallExpression' ||
      call.callee.type !== 'Identifier' ||
      call.callee.name !== 'Component'
    ) {
      return;
    }

    const metadata = call.arguments[0];
    if (metadata?.type !== 'ObjectExpression') {
      return;
    }

    for (const prop of metadata.properties) {
      if (
        prop.type !== 'Property' ||
        prop.computed ||
        prop.key.type !== 'Identifier'
      ) {
        continue;
      }

      switch (prop.key.name) {
        case 'templateUrl': {
          if (!isStringLiteral(prop.value)) {
            break;
          }
          const name = nextVarName('template');
          imports.push({
            name,
            path:
              relativePath(prop.value.value) +
              (options.templateRawSuffix ? '?raw' : ''),
          });
          s.overwrite(prop.start, prop.end, `template: ${name}`);
          break;
        }
        case 'styleUrl': {
          if (!isStringLiteral(prop.value)) {
            break;
          }
          s.overwrite(prop.start, prop.end, styles([prop.value]));
          break;
        }
        case 'styleUrls': {
          if (prop.value.type !== 'ArrayExpression') {
            break;
          }
          s.overwrite(
            prop.start,
            prop.end,
            styles(prop.value.elements.filter(isStringLiteral)),
          );
          break;
        }
      }
    }
  }

  function styles(paths: StringLiteral[]) {
    const names = options.importStyles
      ? paths.map(({ value }) => {
          const name = nextVarName('style');
          imports.push({
            name,
            path:
              relativePath(value) +
              (options.styleInlineSuffix ? '?inline' : ''),
          });
          return name;
        })
      : [];
    return `styles: [${names.join(', ')}]`;
  }

  /**
   * Add the decorators Angular's JIT compiler needs to signal-based props:
   * `myInput = input.required({ alias: 'a' })`
   * -> `@Input({ ...{ alias: 'a' }, isSignal: true, required: true }) myInput = ...`
   */
  function decorateSignalProp(prop: PropertyDefinition) {
    const name = propName(prop.key, prop.computed);
    const call = name ? parseSignalCall(prop.value) : undefined;
    if (!name || !call) {
      return;
    }

    const { fn, required, args } = call;
    const objectArg = (arg?: Argument) =>
      arg?.type === 'ObjectExpression' ? arg : undefined;
    const signalOptions = (options?: ObjectExpression) =>
      `{ ${options ? `...${text(options)}, ` : ''}isSignal: true${
        required ? ', required: true' : ''
      } }`;

    const decorators: string[] = [];
    switch (fn) {
      case 'input': {
        const options = objectArg(required ? args[0] : args[1]);
        decorators.push(`Input(${signalOptions(options)})`);
        break;
      }
      case 'model': {
        const options = objectArg(required ? args[0] : args[1]);
        const alias = options && getProp(options, 'alias');
        const outputName = `${isStringLiteral(alias) ? alias.value : name}Change`;
        decorators.push(
          `Input(${signalOptions(options)})`,
          `Output(${JSON.stringify(outputName)})`,
        );
        break;
      }
      case 'output':
      case 'outputFromObservable': {
        const options = objectArg(fn === 'output' ? args[0] : args[1]);
        const alias = options && getProp(options, 'alias');
        decorators.push(`Output(${alias ? text(alias) : ''})`);
        break;
      }
      case 'viewChild':
      case 'viewChildren':
      case 'contentChild':
      case 'contentChildren': {
        const [locator, options] = args;
        /* The locator is mandatory. */
        if (!locator) {
          return;
        }
        const decorator = fn[0].toUpperCase() + fn.slice(1);
        decorators.push(
          `${decorator}(${text(locator)}, ${signalOptions(objectArg(options))})`,
        );
        break;
      }
      default:
        return;
    }

    needsAngularCore = true;
    s.appendLeft(
      prop.start,
      decorators.map((decorator) => `@${ANGULAR_CORE}.${decorator} `).join(''),
    );
  }

  /**
   * Emit `design:paramtypes` like TypeScript's `emitDecoratorMetadata` does.
   * Angular's JIT compiler reads it to resolve constructor dependencies.
   *
   * The type references are plain value references in the source, so SWC Next
   * keeps their imports and rewrites them for CommonJS.
   */
  function emitParamTypes(cls: Class) {
    const ctor = cls.body.body.find(
      (member) =>
        member.type === 'MethodDefinition' && member.kind === 'constructor',
    );
    if (ctor?.type !== 'MethodDefinition') {
      return;
    }

    const types = ctor.value.params.map((param) => {
      const target =
        param.type === 'TSParameterProperty' ? param.parameter : param;
      const annotation =
        target.type === 'AssignmentPattern'
          ? target.left.typeAnnotation
          : target.typeAnnotation;
      return serializeType(annotation?.typeAnnotation);
    });

    needsMetadataHelper = true;
    /* Last in source order means applied first, like TypeScript's `__metadata`. */
    const lastDecorator = cls.decorators[cls.decorators.length - 1];
    s.appendRight(
      lastDecorator.end,
      ` @${METADATA_HELPER}("design:paramtypes", [${types.join(', ')}])`,
    );
  }
}

/**
 * Serialize a type annotation the way TypeScript's `emitDecoratorMetadata` does
 * (simplified: conditional, mapped, indexed types etc. are serialized as `Object`).
 */
function serializeType(type: TSType | undefined): string {
  switch (type?.type) {
    case 'TSStringKeyword':
    case 'TSTemplateLiteralType':
      return 'String';
    case 'TSNumberKeyword':
      return 'Number';
    case 'TSBooleanKeyword':
      return 'Boolean';
    case 'TSBigIntKeyword':
      return 'BigInt';
    case 'TSSymbolKeyword':
      return 'Symbol';
    case 'TSVoidKeyword':
    case 'TSUndefinedKeyword':
    case 'TSNullKeyword':
    case 'TSNeverKeyword':
      return 'void 0';
    case 'TSFunctionType':
    case 'TSConstructorType':
      return 'Function';
    case 'TSArrayType':
    case 'TSTupleType':
      return 'Array';
    case 'TSLiteralType': {
      const value = 'value' in type.literal ? type.literal.value : undefined;
      switch (typeof value) {
        case 'string':
          return 'String';
        case 'number':
          return 'Number';
        case 'boolean':
          return 'Boolean';
        default:
          return 'Object';
      }
    }
    case 'TSUnionType':
    case 'TSIntersectionType': {
      /* Like TypeScript: ignore `null`/`undefined`/`never`, then use the
       * common serialization if there is one. */
      const serialized = new Set(
        type.types
          .filter(
            ({ type }) =>
              type !== 'TSNullKeyword' &&
              type !== 'TSUndefinedKeyword' &&
              type !== 'TSNeverKeyword',
          )
          .map(serializeType),
      );
      return serialized.size === 1 ? [...serialized][0] : 'Object';
    }
    case 'TSTypeReference': {
      const entity = entityName(type.typeName);
      if (!entity) {
        return 'Object';
      }
      const [root] = entity.split('.');
      return `typeof ${root} === "undefined" ? Object : ${entity}`;
    }
    default:
      return 'Object';
  }
}

function entityName(
  name: TSTypeName | TSQualifiedNameLeft,
): string | undefined {
  switch (name.type) {
    case 'Identifier':
      return name.name;
    case 'TSQualifiedName': {
      const left = entityName(name.left);
      return left && `${left}.${name.right.name}`;
    }
    default:
      return undefined;
  }
}

/**
 * Match `fn(...)` and `fn.required(...)`.
 */
function parseSignalCall(expression: Expression | null) {
  if (expression?.type !== 'CallExpression') {
    return undefined;
  }

  const { callee } = expression;
  if (callee.type === 'Identifier') {
    return { fn: callee.name, required: false, args: expression.arguments };
  }

  if (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.object.type === 'Identifier' &&
    callee.property.type === 'Identifier' &&
    callee.property.name === 'required'
  ) {
    return {
      fn: callee.object.name,
      required: true,
      args: expression.arguments,
    };
  }

  return undefined;
}

function propName(key: PropertyKey, computed: boolean) {
  if (computed) {
    return undefined;
  }
  if (key.type === 'Identifier') {
    return key.name;
  }
  if (isStringLiteral(key)) {
    return key.value;
  }
  return undefined;
}

function getProp(object: ObjectExpression, name: string) {
  for (const prop of object.properties) {
    if (
      prop.type === 'Property' &&
      propName(prop.key, prop.computed) === name
    ) {
      return prop.value;
    }
  }
  return undefined;
}

function isStringLiteral(node: unknown): node is StringLiteral {
  return (
    typeof node === 'object' &&
    node !== null &&
    (node as StringLiteral).type === 'Literal' &&
    typeof (node as StringLiteral).value === 'string'
  );
}

/* Keep backward compatibility with `templateUrl: 'my.component.html'`. */
function relativePath(path: string) {
  return path.startsWith('./') ? path : `./${path}`;
}
