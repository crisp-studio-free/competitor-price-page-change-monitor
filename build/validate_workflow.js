#!/usr/bin/env node
/**
 * validate_workflow.js — checks the workflow JSON against the n8n node schema
 * of the installed n8n-nodes-base package.
 *
 * Usage:
 *   N8N_MODULES=/workspace/.tools/n8ncli/node_modules node build/validate_workflow.js [path/to/workflow.json]
 *
 * What it checks
 *  1. The file is valid JSON.
 *  2. Every node has a unique id and name.
 *  3. Every node type exists in n8n-nodes-base and the typeVersion is supported.
 *  4. Every connection points to an existing node and a valid output index.
 *  5. Triggers have no incoming connection; every other real node has one.
 *  6. Required top-level parameters declared by the node description are present.
 *  7. Every {{ }} expression is balanced and every Code node compiles.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const HERE = __dirname;
const WORKFLOW_PATH = process.argv[2] || path.join(HERE, '..', 'workflow', 'competitor-price-page-change-monitor.json');
const MODULES = process.env.N8N_MODULES || path.join(HERE, '..', '..', '.tools', 'n8ncli', 'node_modules');
const BASE_PKG = path.join(MODULES, 'n8n-nodes-base');

const errors = [];
const warnings = [];
const notes = [];
const fail = (m) => errors.push(m);

// ---------------------------------------------------------------------------
// 1. Load JSON
// ---------------------------------------------------------------------------
let workflow;
try {
  workflow = JSON.parse(fs.readFileSync(WORKFLOW_PATH, 'utf8'));
} catch (e) {
  console.error('✗ not valid JSON:', e.message);
  process.exit(1);
}
notes.push(`workflow: ${workflow.name} — ${workflow.nodes.length} nodes`);

// ---------------------------------------------------------------------------
// 2. Build the node schema map from the installed n8n-nodes-base
// ---------------------------------------------------------------------------
const pkg = JSON.parse(fs.readFileSync(path.join(BASE_PKG, 'package.json'), 'utf8'));
const nodeFiles = pkg.n8n.nodes;
const schema = new Map(); // "n8n-nodes-base.name" -> { description, file }

for (const rel of nodeFiles) {
  let mod;
  try {
    mod = require(path.join(BASE_PKG, rel));
  } catch (e) {
    continue; // optional module missing a dependency
  }
  for (const key of Object.keys(mod)) {
    const cls = mod[key];
    if (typeof cls !== 'function') continue;
    let inst = null;
    let desc = cls.description;
    if (!desc || !desc.name || !desc.properties) {
      try { inst = new cls(); desc = inst.description; } catch (e) { desc = null; }
    }
    if (!desc || !desc.name) continue;
    // Supported typeVersions: versioned router nodes expose nodeVersions keys.
    let versions = null;
    if (inst && inst.nodeVersions) versions = Object.keys(inst.nodeVersions).map(Number);
    else if (Array.isArray(desc.version)) versions = desc.version;
    else if (desc.defaultVersion !== undefined) versions = [desc.defaultVersion];
    const typeName = 'n8n-nodes-base.' + desc.name;
    if (!schema.has(typeName)) schema.set(typeName, { description: desc, versions, file: rel });
  }
}

// ---------------------------------------------------------------------------
// 3. Node checks
// ---------------------------------------------------------------------------
const ids = new Set();
const names = new Set();
const nodeByName = new Map();

for (const n of workflow.nodes) {
  if (ids.has(n.id)) fail(`duplicate node id: ${n.id}`);
  ids.add(n.id);
  if (names.has(n.name)) fail(`duplicate node name: ${n.name}`);
  names.add(n.name);
  nodeByName.set(n.name, n);
}

for (const n of workflow.nodes) {
  const info = schema.get(n.type);
  if (n.type === 'n8n-nodes-base.stickyNote') {
    if (n.typeVersion !== 1) fail(`${n.name}: stickyNote typeVersion ${n.typeVersion} != 1`);
    continue;
  }
  if (!info) {
    fail(`${n.name}: unknown node type ${n.type}`);
    continue;
  }
  const d = info.description;
  const versions = info.versions;
  if (versions && !versions.includes(n.typeVersion)) {
    fail(`${n.name}: ${n.type} typeVersion ${n.typeVersion} not in supported [${versions.join(', ')}]`);
  }

  // Required top-level parameters (only those without displayOptions gating)
  const params = n.parameters || {};
  for (const p of d.properties || []) {
    if (p.required === true && !p.displayOptions) {
      const v = params[p.name];
      const missing = v === undefined || v === '' || (v && typeof v === 'object' && Object.keys(v).length === 0);
      if (missing) fail(`${n.name}: required parameter "${p.name}" is missing`);
    }
  }

  // Expressions balanced
  const walk = (value, keyPath) => {
    if (typeof value === 'string') {
      const opens = (value.match(/\{\{/g) || []).length;
      const closes = (value.match(/\}\}/g) || []).length;
      if (opens !== closes) fail(`${n.name}: unbalanced expression in ${keyPath} ("{{" x${opens} vs "}}" x${closes})`);
      if (value.includes('={{') && opens === 0) fail(`${n.name}: expression marker "=" without {{ }} in ${keyPath}`);
    } else if (Array.isArray(value)) {
      value.forEach((v, i) => walk(v, `${keyPath}[${i}]`));
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) walk(v, `${keyPath}.${k}`);
    }
  };
  walk(params, 'parameters');

  // Code nodes must compile
  if (n.type === 'n8n-nodes-base.code') {
    if (!params.jsCode || !params.jsCode.trim()) fail(`${n.name}: empty jsCode`);
    else {
      try { new Function('$input', '$now', '$json', '$', params.jsCode); }
      catch (e) { fail(`${n.name}: jsCode does not compile — ${e.message}`); }
    }
  }
}

// ---------------------------------------------------------------------------
// 4. Connection checks
// ---------------------------------------------------------------------------
const incoming = new Map(workflow.nodes.map((n) => [n.name, 0]));
for (const [srcName, conf] of Object.entries(workflow.connections || {})) {
  const src = nodeByName.get(srcName);
  if (!src) { fail(`connection source missing: ${srcName}`); continue; }
  const info = schema.get(src.type);
  const outCount = info && Array.isArray(info.description.outputs) ? info.description.outputs.length : null;
  (conf.main || []).forEach((branch, branchIndex) => {
    if (outCount !== null && branchIndex >= outCount) {
      fail(`${srcName}: connection on output ${branchIndex}, node has ${outCount} outputs`);
    }
    for (const link of branch || []) {
      if (!nodeByName.has(link.node)) fail(`${srcName}: connection to unknown node "${link.node}"`);
      else incoming.set(link.node, (incoming.get(link.node) || 0) + 1);
    }
  });
}

for (const n of workflow.nodes) {
  if (n.type === 'n8n-nodes-base.stickyNote') continue;
  const info = schema.get(n.type);
  const isTrigger = info && Array.isArray(info.description.inputs) && info.description.inputs.length === 0;
  const inc = incoming.get(n.name) || 0;
  if (isTrigger && inc > 0) fail(`${n.name}: trigger node should not have incoming connections`);
  if (!isTrigger && inc === 0) fail(`${n.name}: no incoming connection`);
}

// ---------------------------------------------------------------------------
// 5. Report
// ---------------------------------------------------------------------------
const types = [...new Set(workflow.nodes.filter((n) => n.type !== 'n8n-nodes-base.stickyNote').map((n) => `${n.type}@${n.typeVersion}`))];
notes.push('functional node types: ' + types.join(', '));
for (const w of warnings) notes.push('WARN ' + w);

if (errors.length) {
  console.log(notes.join('\n'));
  console.error(`\n✗ FAIL — ${errors.length} problem(s):`);
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}
console.log(notes.join('\n'));
console.log(`\n✓ PASS — ${workflow.nodes.length} nodes (${workflow.nodes.filter((n) => n.type !== 'n8n-nodes-base.stickyNote').length} functional + ${workflow.nodes.filter((n) => n.type === 'n8n-nodes-base.stickyNote').length} sticky notes), schema checked against n8n-nodes-base (${schema.size} node types loaded)`);
