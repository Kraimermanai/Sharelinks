import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = new URL("../", import.meta.url);

function withExtension(specifier) {
  if (/\.[a-z0-9]+$/i.test(specifier)) {
    return specifier;
  }
  return `${specifier}.ts`;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "next/link") {
    return {
      shortCircuit: true,
      url: new URL("./mocks/next-link.mjs", import.meta.url).href,
    };
  }

  if (specifier.startsWith("@/")) {
    const mapped = withExtension(specifier.slice(2));
    const tsxGuess = mapped.endsWith(".ts")
      ? mapped.replace(/\.ts$/, ".tsx")
      : mapped;
    try {
      return await nextResolve(new URL(mapped, ROOT).href, context);
    } catch {
      return nextResolve(new URL(tsxGuess, ROOT).href, context);
    }
  }

  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    !/\.[a-z0-9]+$/i.test(specifier)
  ) {
    try {
      return await nextResolve(`${specifier}.ts`, context);
    } catch {
      try {
        return await nextResolve(`${specifier}.tsx`, context);
      } catch {
        return nextResolve(specifier, context);
      }
    }
  }

  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.startsWith("file:") && (url.endsWith(".ts") || url.endsWith(".tsx"))) {
    const filename = fileURLToPath(url);
    if (filename.includes("/node_modules/")) {
      return nextLoad(url, context);
    }
    const source = readFileSync(filename, "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
      },
      fileName: filename,
    });
    return {
      format: "module",
      shortCircuit: true,
      source: outputText,
    };
  }
  return nextLoad(url, context);
}
