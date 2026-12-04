#!/usr/bin/env python3
"""Mechanical Fastify -> Express port for the route layer.

The handlers were written as `(req, reply)` against Fastify's reply API. Express
exposes the same operations under different names, so this rewrites the call
sites one to one; anything that needs real thought is left for the caller to
review (the script prints every file it touched).
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
SRC = ROOT / "apps" / "api" / "src"
TEST = ROOT / "apps" / "api" / "test"

IMPORT_FIXES = [
    ("import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';",
     "import type { Router, Request, Response } from 'express';"),
    ("import type { FastifyReply, FastifyRequest } from 'fastify';",
     "import type { Request, Response } from 'express';"),
    ("import type { FastifyInstance, FastifyRequest } from 'fastify';",
     "import type { Router, Request } from 'express';"),
    ("import type { FastifyInstance } from 'fastify';",
     "import type { Router } from 'express';"),
    ("import type { FastifyInstance, FastifyReply } from 'fastify';",
     "import type { Router, Response } from 'express';"),
]


def port(text: str) -> str:
    for a, b in IMPORT_FIXES:
        text = text.replace(a, b)
    text = text.replace("FastifyInstance", "Router")
    text = text.replace("FastifyRequest", "Request")
    text = text.replace("FastifyReply", "Response")
    text = re.sub(r"\breply\.header\(", "res.set(", text)
    text = re.sub(r"\breply\.status\(", "res.status(", text)
    text = re.sub(r"\breply\.send\(", "res.send(", text)
    text = re.sub(r"\breply\.type\(", "res.type(", text)
    text = re.sub(r"\breply\.redirect\(", "res.redirect(", text)
    text = re.sub(r"\breply\.getHeader\(", "res.getHeader(", text)
    text = re.sub(r"\breply\.statusCode\b", "res.statusCode", text)
    text = re.sub(r"\breply\.raw\b", "res", text)
    text = re.sub(r"\breply\b", "res", text)
    return text


def main() -> int:
    touched = []
    for base in (SRC / "routes", SRC / "lib", SRC / "application"):
        for p in sorted(base.rglob("*.ts")):
            s = p.read_text(encoding="utf-8")
            n = port(s)
            if n != s:
                p.write_text(n, encoding="utf-8")
                touched.append(str(p.relative_to(ROOT)))
    # openapi.ts: collectRoutes no longer hooks a framework, it takes the registry.
    oa = SRC / "openapi.ts"
    s = oa.read_text(encoding="utf-8")
    s = s.replace("import type { FastifyInstance } from 'fastify';\n", "")
    s = s.replace("interface RouteInfo { method: string; url: string }",
                  "export interface RouteInfo { method: string; url: string }")
    s = re.sub(r"export function collectRoutes\(app: FastifyInstance\): RouteInfo\[\] \{.*?\n\}\n",
               "export function collectRoutes(routes: RouteInfo[]): RouteInfo[] {\n"
               "  return routes.filter((r) => r.method !== 'head' && r.method !== 'options');\n}\n",
               s, flags=re.S)
    oa.write_text(s, encoding="utf-8")
    touched.append("apps/api/src/openapi.ts")

    # tests: the app object is the Express-backed PandaApp, not a Fastify instance.
    h = TEST / "helpers.ts"
    s = h.read_text(encoding="utf-8")
    s = s.replace("import type { FastifyInstance } from 'fastify';\n", "")
    s = s.replace("import { buildApp } from '../src/app.js';",
                  "import { buildApp, type PandaApp } from '../src/app.js';")
    s = s.replace("export interface TestContext { app: FastifyInstance;",
                  "export interface TestContext { app: PandaApp;")
    h.write_text(s, encoding="utf-8")
    touched.append("apps/api/test/helpers.ts")
    for t in sorted(TEST.glob("*.ts")):
        s = t.read_text(encoding="utf-8")
        n = s.replace("import type { FastifyInstance } from 'fastify';\n", "")
        if n != s:
            t.write_text(n, encoding="utf-8")
            touched.append(str(t.relative_to(ROOT)))
    print("\n".join(touched))
    return 0


if __name__ == "__main__":
    sys.exit(main())
