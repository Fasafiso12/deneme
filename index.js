const fs = require("fs");
const chalk = require("chalk");
const path = require("path");

function getAllDartFiles(dir) {
  let results = [];

  const list = fs.readdirSync(dir);

  list.forEach(file => {
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);

    if (stat && stat.isDirectory()) {
      results = results.concat(getAllDartFiles(fullPath));
    } else if (file.endsWith(".dart")) {
      results.push(fullPath);
    }
  });

  return results;
}

// ---------------- ARGUMENTS ----------------
const args = process.argv.slice(2);

const focusArg = args.find(a => a.startsWith("--focus="));
const focusName = focusArg ? focusArg.split("=")[1] : null;


const file = args[0];
const outputJson = args.includes("--json");

// ---------------- TOKENIZER ----------------
function tokenize(code) {
  return code
    .replace(/[\(\)\{\}\[\],:]/g, " $& ")
    .split(/\s+/)
    .filter(Boolean);
}
function findNode(node, target) {
  if (node.name === target) return node;

  for (const child of node.children) {
    const found = findNode(child, target);
    if (found) return found;
  }

  return null;
}

// ---------------- AST BUILDER ----------------
function buildAST(tokens, classMap) {
  const root = { name: "root", children: [] };
  const stack = [root];

  let lastIdentifier = null;
  let lastParam = null;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const next = tokens[i + 1];

    // param
    if (/^[a-z][A-Za-z0-9_]*/.test(token) && next === ":") {
      lastParam = token;
      i++;
      continue;
    }

    // identifier
    if (/^[A-Z][A-Za-z0-9_]*/.test(token)) {
      lastIdentifier = token;
      continue;
    }

    // ARRAY
    if (token === "[") {
      const arrayNode = {
        name: lastParam || "list",
        children: []
      };

      stack[stack.length - 1].children.push(arrayNode);
      stack.push(arrayNode);

      lastParam = null;
      continue;
    }

    if (token === "]") {
      stack.pop();
      continue;
    }

    // '('
    if (token === "(" && (lastIdentifier || lastParam)) {
      let parent = stack[stack.length - 1];

      // param node
      if (lastParam) {
        const paramNode = {
          name: lastParam,
          children: []
        };

        parent.children.push(paramNode);
        stack.push(paramNode);

        parent = paramNode;
        lastParam = null;
      }

      // widget node
      if (lastIdentifier) {
        const node = {
          name: lastIdentifier,
          children: []
        };

        parent.children.push(node);
        stack.push(node);

        // 🔥 BURASI YENİ: class bağlantısı
        if (classMap[lastIdentifier]) {
          const innerTokens = tokenize(classMap[lastIdentifier]);
          const innerAST = buildAST(innerTokens, classMap);

          node.children.push(...innerAST.children);
        }

        lastIdentifier = null;
      }
    }

    // ')'
    if (token === ")") {
      stack.pop();
    }
  }

  return root;
}

// ---------------- PRINT ----------------
function printTree(node, prefix = "", isLast = true) {
  let name = node.name;

  // renk
  if (/^[A-Z]/.test(name)) {
    name = chalk.bold.cyan(name);
  } else {
    name = chalk.yellow(name);
  }

  if (node.name !== "root") {
    const connector = isLast ? "└─ " : "├─ ";
    console.log(prefix + connector + name);
  }

  const newPrefix = prefix + (isLast ? "   " : "│  ");

  node.children.forEach((child, index) => {
    const isChildLast = index === node.children.length - 1;
    printTree(child, newPrefix, isChildLast);
  });
}

// ---------------- MAIN ----------------
if (!file) {
  console.log("Kullanım: node index.js main.dart");
  process.exit();
}

let code = "";

const stat = fs.statSync(file);

if (stat.isDirectory()) {
  const files = getAllDartFiles(file);

  files.forEach(f => {
    const content = fs.readFileSync(f, "utf-8");
    code += "\n" + content;
  });

  console.log("Toplam dosya:", files.length);
} else {
  code = fs.readFileSync(file, "utf-8");
}
const classMap = extractClasses(code);

const tokens = tokenize(code);
const ast = buildAST(tokens, classMap);

if (outputJson) {
  console.log(JSON.stringify(ast, null, 2));
} else {
  let outputTree = ast;

if (focusName) {
  const found = findNode(ast, focusName);
  if (found) {
    outputTree = found;
  } else {
    console.log("Bulunamadı:", focusName);
  }
}

printTree(outputTree);
}
//-----------  CLASS MAP  ---------------
function extractClasses(code) {
  const classMap = {};

  const classRegex = /class\s+([A-Za-z0-9_]+)[^{]*\{([\s\S]*?)\}/g;

  let match;

  while ((match = classRegex.exec(code)) !== null) {
    const className = match[1];
    const classBody = match[2];

    classMap[className] = classBody;
  }

  return classMap;
}