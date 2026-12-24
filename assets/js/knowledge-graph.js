(function () {
  "use strict";

  const DOMAINS = [
    { id: "cpp", name: "C/C++ 与编译调试", en: "C/C++ & Compilers", color: "#60a5fa", anchor: [0.27, 0.27] },
    { id: "linux", name: "Linux 内核、性能与网络", en: "Linux, Perf & Net", color: "#34d399", anchor: [0.55, 0.21] },
    { id: "go", name: "Go、后端架构与存储", en: "Go, Backend & Storage", color: "#2dd4bf", anchor: [0.35, 0.58] },
    { id: "cloud", name: "云原生与可观测性", en: "Cloud Native & OTel", color: "#fb7185", anchor: [0.80, 0.26] },
    { id: "ai", name: "AI、大模型与编程智能体", en: "AI, LLMs & Agents", color: "#a78bfa", anchor: [0.69, 0.56] },
    { id: "game", name: "游戏开发、Web 与工具链", en: "Game, Web & Tools", color: "#fbbf24", anchor: [0.53, 0.79] },
    { id: "life", name: "英语学习与生活随笔", en: "English & Life", color: "#f472b6", anchor: [0.85, 0.74] }
  ];

  const CAT_TO_DOMAIN = {
    "C/C++": "cpp", "GCC/Clang": "cpp", "Debuggers": "cpp", "Assembly Language": "cpp", "Zig": "cpp",
    "GoLang": "go", "Protocol Buffers": "go", "分布式": "go", "基础理论": "go", "Programming": "go",
    "MySQL": "go", "ETCD": "go", "Redis": "go", "DB": "go", "ClickHouse": "go", "数据库": "go", "Database": "go",
    "Linux Performance": "linux", "Linux": "linux", "TCP/IP": "linux", "Bash": "linux", "计算机安全": "linux", "Nginx": "linux",
    "云原生": "cloud", "Kubernetes": "cloud", "微服务": "cloud",
    "ML": "ai", "AI": "ai", "Papers": "ai",
    "Game": "game", "Web": "game", "Lua": "game", "Python": "game", "编程语言": "game",
    "Tools": "game", "版本控制": "game", "VS Code": "game",
    "杂记": "life", "英语学习": "life"
  };

  function classifyDomain(cat, tags) {
    if (CAT_TO_DOMAIN[cat]) return CAT_TO_DOMAIN[cat];
    const hay = (cat + " " + (tags || []).join(" ")).toLowerCase();
    if (/(ai|llm|agent|gpt|claude|codex|mcp|ml|prompt)/.test(hay)) return "ai";
    if (/(k8s|kubernetes|docker|helm|otel|prometheus|云原生|istio|argo)/.test(hay)) return "cloud";
    if (/(linux|ebpf|perf|tcp|http|tls|kernel|nginx|bash)/.test(hay)) return "linux";
    if (/(c\+\+|cpp|clang|gcc|cmake|bazel|gdb|zig|asm)/.test(hay)) return "cpp";
    if (/(go|proto|mysql|redis|etcd|sqlite|mongo|分布式|数据库|sql)/.test(hay)) return "go";
    if (/(game|godot|cocos|web|vue|vite|git|tool|lua|python|blender)/.test(hay)) return "game";
    return "life";
  }

  function normUrl(u) {
    if (!u) return "";
    const m = String(u).match(/\/posts\/[^/?#]+/i);
    if (m) return m[0].replace(/\/+$/, "").toLowerCase();
    return String(u).replace(/\/+$/, "").toLowerCase();
  }

  function shortLabel(title) {
    let t = String(title || "").trim();
    t = t.replace(/\s+in\s+Action$/i, "");
    t = t.replace(/\s*\([^)]*\)\s*/g, " ").trim();
    if (t.indexOf("：") !== -1) {
      const left = t.split("：")[0].trim();
      if (left.length >= 2 && left.length <= 18) t = left;
    } else if (t.indexOf(": ") !== -1 && t.length > 20) {
      const left = t.split(": ")[0].trim();
      if (left.length >= 2 && left.length <= 18) t = left;
    }
    t = t.replace(/^Kubernetes\s+集群\s+/i, "K8s ").replace(/^Kubernetes\s+/i, "K8s ").replace(/^CPP\s+/i, "C++ ");
    if (t.length > 20) t = t.slice(0, 19).trim() + "…";
    return t;
  }

  function mulberry32(seed) {
    return function () {
      let t = (seed += 0x6d2b79f5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexToRgba(hex, alpha) {
    const clean = hex.replace("#", "");
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return "rgba(" + r + "," + g + "," + b + "," + alpha + ")";
  }

  function initGraph(root) {
    const dataUrl = root.getAttribute("data-graph-url") || "/assets/js/data/knowledge-graph.json";
    const canvas = root.querySelector(".obs-kg-canvas");
    const tooltip = root.querySelector(".obs-kg-tooltip");
    const statsEl = root.querySelector(".obs-kg-stats");
    const groupsEl = root.querySelector(".obs-kg-groups-list");
    const searchInput = root.querySelector(".obs-kg-search");
    const searchMeta = root.querySelector(".obs-kg-search-meta");
    const clearSearchBtn = root.querySelector(".obs-kg-search-clear");
    const toggleTagsBtn = root.querySelector('[data-action="toggle-tags"]');
    const groupsToggleBtn = root.querySelector(".obs-kg-groups-toggle");
    const groupsPanel = root.querySelector(".obs-kg-groups");
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    const WORLD_W = 1280;
    const WORLD_H = 800;

    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let viewW = 800;
    let viewH = 560;

    // Camera state (world -> screen: sx = (wx - camX) * zoom + viewW / 2)
    let camX = WORLD_W * 0.54;
    let camY = WORLD_H * 0.5;
    let zoom = 0.85;
    let targetCamX = camX;
    let targetCamY = camY;
    let targetZoom = zoom;
    let animatingCamera = false;

    let nodes = [];
    let edges = [];
    let adj = new Map();
    let domainCounts = {};
    let totalPosts = 0;
    let backlinkCount = 0;

    // Interactive state
    let hoveredNode = null;
    let hoveredDomain = null;
    let activeDomain = null;
    let searchQuery = "";
    let matchedSet = new Set();
    let showTagEdges = true;

    let isDraggingNode = false;
    let draggedNode = null;
    let isPanning = false;
    let pointerDownPos = { x: 0, y: 0 };
    let lastPointerPos = { x: 0, y: 0 };
    let pointerMoved = false;

    // Physics state
    let alpha = 0;
    let rafId = null;

    function resize() {
      const rect = canvas.parentElement.getBoundingClientRect();
      viewW = Math.max(300, Math.floor(rect.width));
      viewH = Math.max(360, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(viewW * dpr);
      canvas.height = Math.floor(viewH * dpr);
      canvas.style.width = viewW + "px";
      canvas.style.height = viewH + "px";
      if (!animatingCamera && !nodes.length) {
        zoom = Math.min(viewW / 1080, viewH / 760);
        targetZoom = zoom;
      }
      requestDraw();
    }

    function fitView(animate) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n.x < minX) minX = n.x;
        if (n.x > maxX) maxX = n.x;
        if (n.y < minY) minY = n.y;
        if (n.y > maxY) maxY = n.y;
      }
      if (!isFinite(minX)) {
        minX = 160; maxX = 1120; minY = 80; maxY = 720;
      }
      const spanX = Math.max(400, maxX - minX + 120);
      const spanY = Math.max(360, maxY - minY + 120);
      const fitZ = Math.min((viewW - 36) / spanX, (viewH - 36) / spanY);
      const nextZoom = Math.max(0.45, Math.min(1.25, fitZ));
      const nextX = (minX + maxX) * 0.5;
      const nextY = (minY + maxY) * 0.5;
      if (animate) {
        targetCamX = nextX;
        targetCamY = nextY;
        targetZoom = nextZoom;
        animatingCamera = true;
        requestDraw();
      } else {
        camX = targetCamX = nextX;
        camY = targetCamY = nextY;
        zoom = targetZoom = nextZoom;
      }
    }

    function focusWorldPoint(wx, wy, z) {
      targetCamX = wx;
      targetCamY = wy;
      targetZoom = Math.max(0.55, Math.min(2.6, z));
      animatingCamera = true;
      requestDraw();
    }

    function screenToWorld(sx, sy) {
      return {
        x: (sx - viewW / 2) / zoom + camX,
        y: (sy - viewH / 2) / zoom + camY
      };
    }

    function worldToScreen(wx, wy) {
      return {
        x: (wx - camX) * zoom + viewW / 2,
        y: (wy - camY) * zoom + viewH / 2
      };
    }

    function buildGraph(rawPosts) {
      const rng = mulberry32(42);
      const domMap = {};
      DOMAINS.forEach(function (d) {
        domMap[d.id] = d;
        domainCounts[d.id] = 0;
      });

      const postNodes = [];
      const urlToNode = new Map();

      rawPosts.forEach(function (p, idx) {
        const tags = Array.isArray(p.tags) ? p.tags.filter(Boolean) : [];
        const domId = classifyDomain(p.category || "", tags);
        domainCounts[domId] = (domainCounts[domId] || 0) + 1;
        const node = {
          id: "p-" + idx,
          kind: "post",
          title: p.title || "Untitled",
          label: shortLabel(p.title || "Untitled"),
          url: p.url || "#",
          normUrl: normUrl(p.url),
          date: p.date || "",
          category: p.category || "Uncategorized",
          tags: tags,
          rawLinks: Array.isArray(p.links) ? p.links : [],
          domain: domId,
          color: domMap[domId].color,
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          r: 4,
          degree: 0,
          backlinks: 0,
          searchHay: ((p.title || "") + " " + (p.category || "") + " " + tags.join(" ") + " " + domMap[domId].name + " " + domMap[domId].en).toLowerCase()
        };
        postNodes.push(node);
        if (node.normUrl) urlToNode.set(node.normUrl, node);
      });

      totalPosts = postNodes.length;

      const hubNodes = DOMAINS.map(function (d) {
        const cnt = domainCounts[d.id] || 0;
        const hx = d.anchor[0] * WORLD_W;
        const hy = d.anchor[1] * WORLD_H;
        return {
          id: "hub-" + d.id,
          kind: "hub",
          title: d.name,
          label: d.name,
          en: d.en,
          domain: d.id,
          color: d.color,
          count: cnt,
          x: hx,
          y: hy,
          anchorX: hx,
          anchorY: hy,
          vx: 0,
          vy: 0,
          r: 10.5 + Math.sqrt(cnt) * 0.85,
          degree: cnt,
          backlinks: 0,
          searchHay: (d.name + " " + d.en).toLowerCase()
        };
      });

      const hubByDom = {};
      hubNodes.forEach(function (h) { hubByDom[h.domain] = h; });

      // Seed initial positions organically around each domain hub
      const domSeen = {};
      postNodes.forEach(function (n) {
        const k = domSeen[n.domain] || 0;
        domSeen[n.domain] = k + 1;
        const total = domainCounts[n.domain] || 1;
        const hub = hubByDom[n.domain];
        const angle = (2 * Math.PI * k) / total + (rng() - 0.5) * 0.25;
        const rad = 54 + (k % 3) * 32 + rng() * 34;
        n.x = hub.x + rad * Math.cos(angle);
        n.y = hub.y + rad * Math.sin(angle);
      });

      nodes = hubNodes.concat(postNodes);
      edges = [];
      adj = new Map();
      nodes.forEach(function (n) { adj.set(n.id, new Set()); });

      function addEdge(a, b, kind) {
        edges.push({ source: a, target: b, kind: kind });
        adj.get(a.id).add(b.id);
        adj.get(b.id).add(a.id);
      }

      // 1. Hub spokes
      postNodes.forEach(function (p) {
        addEdge(hubByDom[p.domain], p, "hub");
      });

      // 2. Real post_url backlinks
      const backlinkSeen = new Set();
      postNodes.forEach(function (p) {
        p.rawLinks.forEach(function (lnk) {
          const target = urlToNode.get(normUrl(lnk));
          if (target && target !== p) {
            const key = p.id < target.id ? p.id + "|" + target.id : target.id + "|" + p.id;
            if (!backlinkSeen.has(key)) {
              backlinkSeen.add(key);
              addEdge(p, target, "backlink");
              p.degree += 3;
              target.degree += 3;
              p.backlinks += 1;
              target.backlinks += 1;
            }
          }
        });
      });
      backlinkCount = backlinkSeen.size;

      // 3. Shared tag bridges (2..10 posts per tag)
      const tagMap = new Map();
      postNodes.forEach(function (p) {
        p.tags.forEach(function (t) {
          const k = String(t).trim().toLowerCase();
          if (!k) return;
          if (!tagMap.has(k)) tagMap.set(k, []);
          tagMap.get(k).push(p);
        });
      });

      const tagSeen = new Set();
      tagMap.forEach(function (list) {
        if (list.length >= 2 && list.length <= 10) {
          const anchor = list[0];
          for (let i = 1; i < list.length; i++) {
            const b = list[i];
            const key = anchor.id < b.id ? anchor.id + "|" + b.id : b.id + "|" + anchor.id;
            if (!backlinkSeen.has(key) && !tagSeen.has(key)) {
              tagSeen.add(key);
              addEdge(anchor, b, "tag");
              anchor.degree += 1;
              b.degree += 1;
            }
          }
        }
      });

      // 4. Fine sub-category peers
      const catMap = new Map();
      postNodes.forEach(function (p) {
        if (!catMap.has(p.category)) catMap.set(p.category, []);
        catMap.get(p.category).push(p);
      });
      catMap.forEach(function (list) {
        for (let i = 0; i < list.length - 1; i++) {
          const a = list[i];
          const b = list[i + 1];
          const key = a.id < b.id ? a.id + "|" + b.id : b.id + "|" + a.id;
          if (!backlinkSeen.has(key) && !tagSeen.has(key)) {
            addEdge(a, b, "cat");
          }
        }
      });

      // Radius & importance ranking for semantic LOD labels
      postNodes.forEach(function (p) {
        p.r = Math.min(7.2, 3.1 + Math.sqrt(p.degree) * 0.72);
        p.rankScore = p.backlinks * 5 + p.degree * 1.4 + (p.date >= "2025-01-01" ? 1.5 : 0);
      });

      // Assign per-domain rank so every domain gets balanced landmark labels at default zoom
      DOMAINS.forEach(function (d) {
        const list = postNodes.filter(function (p) { return p.domain === d.id; });
        list.sort(function (a, b) { return b.rankScore - a.rankScore; });
        list.forEach(function (p, rIdx) { p.domRank = rIdx; });
      });

      // Pre-warm physics so the graph starts neatly settled
      for (let s = 0; s < 170; s++) {
        stepPhysics(0.85 * (1 - s / 190) + 0.08);
      }
      nodes.forEach(function (n) { n.vx = 0; n.vy = 0; });
      alpha = 0.02;

      renderUIStats();
      renderGroupsPanel();
      fitView(false);
      requestDraw();
    }

    function stepPhysics(strength) {
      const N = nodes.length;
      const hubs = nodes.slice(0, DOMAINS.length);
      const hubByDom = {};
      hubs.forEach(function (h) { hubByDom[h.domain] = h; });

      // Gentle hub anchor tether (keeps constellations balanced unless dragged)
      for (let i = 0; i < hubs.length; i++) {
        const h = hubs[i];
        if (h === draggedNode) continue;
        h.vx += (h.anchorX - h.x) * 0.035 * strength;
        h.vy += (h.anchorY - h.y) * 0.035 * strength;
      }

      // Repulsion between nodes
      for (let i = 0; i < N; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < N; j++) {
          const b = nodes[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d2 = dx * dx + dy * dy + 0.1;
          const maxR2 = a.kind === "hub" || b.kind === "hub" ? 18000 : 7200;
          if (d2 < maxR2) {
            const d = Math.sqrt(d2);
            const rep = (a.kind === "hub" || b.kind === "hub" ? 950 : 420) / d2;
            const minGap = a.r + b.r + (a.kind === "hub" || b.kind === "hub" ? 32 : 14);
            const push = (rep + (d < minGap ? (minGap - d) * 0.22 : 0)) * strength;
            const fx = (push * dx) / d;
            const fy = (push * dy) / d;
            if (a !== draggedNode) { a.vx += fx; a.vy += fy; }
            if (b !== draggedNode) { b.vx -= fx; b.vy -= fy; }
          }
        }
      }

      // Spring attraction along edges
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        if (e.kind === "tag" && !showTagEdges) continue;
        const a = e.source;
        const b = e.target;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.sqrt(dx * dx + dy * dy) + 0.01;
        let ideal = 75;
        let k = 0.014;
        if (e.kind === "hub") {
          const cnt = domainCounts[a.domain] || 20;
          ideal = cnt > 35 ? 105 : 82;
          k = 0.032;
        } else if (e.kind === "backlink") {
          const same = a.domain === b.domain;
          ideal = same ? 52 : 170;
          k = same ? 0.015 : 0.0055;
        } else if (e.kind === "tag") {
          const same = a.domain === b.domain;
          ideal = same ? 46 : 190;
          k = same ? 0.009 : 0.0025;
        } else if (e.kind === "cat") {
          ideal = 42;
          k = 0.007;
        }
        const f = (d - ideal) * k * strength;
        const fx = (f * dx) / d;
        const fy = (f * dy) / d;
        if (a !== draggedNode && a.kind !== "hub") { a.vx += fx; a.vy += fy; }
        if (b !== draggedNode && b.kind !== "hub") { b.vx -= fx; b.vy -= fy; }
      }

      // Integrate velocity with damping
      for (let i = 0; i < N; i++) {
        const n = nodes[i];
        if (n === draggedNode) {
          n.vx = 0;
          n.vy = 0;
          continue;
        }
        n.vx *= 0.80;
        n.vy *= 0.80;
        const speed = Math.hypot(n.vx, n.vy);
        const cap = 10;
        if (speed > cap) {
          n.vx = (n.vx / speed) * cap;
          n.vy = (n.vy / speed) * cap;
        }
        n.x += n.vx;
        n.y += n.vy;
      }
    }

    function isNodeHighlighted(n) {
      if (hoveredNode) {
        if (n === hoveredNode) return true;
        const nb = adj.get(hoveredNode.id);
        return !!(nb && nb.has(n.id));
      }
      if (searchQuery) {
        return matchedSet.has(n.id);
      }
      const domFilter = hoveredDomain || activeDomain;
      if (domFilter) {
        return n.domain === domFilter;
      }
      return true;
    }

    function draw() {
      rafId = null;

      // Smooth camera interpolation
      if (animatingCamera) {
        camX += (targetCamX - camX) * 0.16;
        camY += (targetCamY - camY) * 0.16;
        zoom += (targetZoom - zoom) * 0.16;
        if (
          Math.abs(targetCamX - camX) < 0.4 &&
          Math.abs(targetCamY - camY) < 0.4 &&
          Math.abs(targetZoom - zoom) < 0.003
        ) {
          camX = targetCamX;
          camY = targetCamY;
          zoom = targetZoom;
          animatingCamera = false;
        }
      }

      // Live physics tick
      if (alpha > 0.003 || isDraggingNode) {
        stepPhysics(isDraggingNode ? 0.45 : alpha);
        if (!isDraggingNode) alpha *= 0.94;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. Deep Obsidian background with radial vignette
      const bgGrad = ctx.createRadialGradient(
        viewW * 0.55, viewH * 0.48, 20,
        viewW * 0.55, viewH * 0.48, Math.max(viewW, viewH) * 0.78
      );
      bgGrad.addColorStop(0, "#1d2030");
      bgGrad.addColorStop(0.55, "#161822");
      bgGrad.addColorStop(1, "#11131b");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, viewW, viewH);

      // Subtle dot grid synced to camera
      const gridStep = 36 * zoom;
      if (gridStep >= 14) {
        const offX = ((viewW / 2 - camX * zoom) % gridStep + gridStep) % gridStep;
        const offY = ((viewH / 2 - camY * zoom) % gridStep + gridStep) % gridStep;
        ctx.fillStyle = "rgba(255,255,255,0.032)";
        for (let gx = offX; gx < viewW; gx += gridStep) {
          for (let gy = offY; gy < viewH; gy += gridStep) {
            ctx.fillRect(gx, gy, 1.3, 1.3);
          }
        }
      }

      const focusMode = !!(hoveredNode || searchQuery || hoveredDomain || activeDomain);

      // World transform
      ctx.save();
      ctx.translate(viewW / 2, viewH / 2);
      ctx.scale(zoom, zoom);
      ctx.translate(-camX, -camY);

      // 2. Ambient constellation halos behind hubs
      for (let i = 0; i < DOMAINS.length; i++) {
        const h = nodes[i];
        if (!h) continue;
        const hi = isNodeHighlighted(h);
        const haloR = (h.count > 30 ? 155 : 128);
        const grad = ctx.createRadialGradient(h.x, h.y, 4, h.x, h.y, haloR);
        const peak = focusMode ? (hi ? 0.30 : 0.05) : 0.24;
        grad.addColorStop(0, hexToRgba(h.color, peak));
        grad.addColorStop(0.5, hexToRgba(h.color, peak * 0.28));
        grad.addColorStop(1, hexToRgba(h.color, 0));
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(h.x, h.y, haloR, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Edges
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        if (e.kind === "tag" && !showTagEdges) continue;
        const a = e.source;
        const b = e.target;

        let edgeActive = false;
        let op = 0.14;
        let lw = 0.85;
        let stroke = a.color;

        if (hoveredNode) {
          edgeActive = a === hoveredNode || b === hoveredNode;
          if (edgeActive) {
            op = e.kind === "backlink" ? 0.85 : 0.58;
            lw = e.kind === "backlink" ? 1.55 : 1.15;
            stroke = e.kind === "backlink" && a.domain !== b.domain ? "#e2e8f0" : a.color;
          } else {
            op = 0.035;
            lw = 0.6;
          }
        } else if (searchQuery) {
          const both = matchedSet.has(a.id) && matchedSet.has(b.id);
          const one = matchedSet.has(a.id) || matchedSet.has(b.id);
          op = both ? 0.55 : one ? 0.18 : 0.03;
          lw = both ? 1.25 : 0.7;
        } else if (hoveredDomain || activeDomain) {
          const df = hoveredDomain || activeDomain;
          const both = a.domain === df && b.domain === df;
          const bridge = (a.domain === df || b.domain === df) && e.kind === "backlink";
          op = both ? (e.kind === "backlink" ? 0.48 : 0.24) : bridge ? 0.36 : 0.03;
          lw = bridge ? 1.15 : 0.85;
          if (bridge) stroke = "#cbd5e1";
        } else {
          if (e.kind === "hub") { op = 0.16; lw = 0.85; }
          else if (e.kind === "cat") { op = 0.12; lw = 0.7; }
          else if (e.kind === "tag") { op = a.domain === b.domain ? 0.20 : 0.11; lw = 0.75; if (a.domain !== b.domain) stroke = "#94a3b8"; }
          else if (e.kind === "backlink") {
            if (a.domain === b.domain) { op = 0.34; lw = 1.0; }
            else { op = 0.22; lw = 0.95; stroke = "#c0caf5"; }
          }
        }

        ctx.strokeStyle = hexToRgba(stroke, op);
        ctx.lineWidth = lw / Math.sqrt(Math.max(0.7, zoom));
        ctx.beginPath();
        if (e.kind === "backlink" && a.domain !== b.domain) {
          const mx = (a.x + b.x) * 0.5;
          const my = (a.y + b.y) * 0.5;
          const cx = mx - (b.y - a.y) * 0.08;
          const cy = my + (b.x - a.x) * 0.08;
          ctx.moveTo(a.x, a.y);
          ctx.quadraticCurveTo(cx, cy, b.x, b.y);
        } else {
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        }
        ctx.stroke();
      }

      // 4. Nodes (articles first, then hubs on top)
      for (let i = DOMAINS.length; i < nodes.length; i++) {
        const n = nodes[i];
        const hi = isNodeHighlighted(n);
        const isFocus = n === hoveredNode || (searchQuery && matchedSet.has(n.id));
        const nodeOp = focusMode ? (hi ? 0.96 : 0.14) : 0.92;
        const r = n.r * (n === hoveredNode ? 1.35 : 1);

        if ((isFocus || n.r >= 5.0) && nodeOp > 0.3) {
          const gr = ctx.createRadialGradient(n.x, n.y, 1, n.x, n.y, r * 2.8);
          gr.addColorStop(0, hexToRgba(n.color, isFocus ? 0.72 : 0.42));
          gr.addColorStop(1, hexToRgba(n.color, 0));
          ctx.fillStyle = gr;
          ctx.beginPath();
          ctx.arc(n.x, n.y, r * 2.8, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = hexToRgba(n.color, nodeOp);
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.fill();

        if (n === hoveredNode || (searchQuery && matchedSet.has(n.id))) {
          ctx.strokeStyle = "#f8fafc";
          ctx.lineWidth = 1.6 / Math.sqrt(Math.max(0.7, zoom));
          ctx.stroke();
        } else if (nodeOp > 0.3) {
          ctx.strokeStyle = "rgba(17,19,27,0.85)";
          ctx.lineWidth = 0.85 / Math.sqrt(Math.max(0.7, zoom));
          ctx.stroke();
        }
      }

      // Hubs
      for (let i = 0; i < DOMAINS.length; i++) {
        const h = nodes[i];
        if (!h) continue;
        const hi = isNodeHighlighted(h);
        const op = focusMode ? (hi ? 1.0 : 0.22) : 0.98;
        const r = h.r * (h === hoveredNode ? 1.12 : 1);

        if (op > 0.4) {
          const gr = ctx.createRadialGradient(h.x, h.y, 2, h.x, h.y, r * 2.4);
          gr.addColorStop(0, hexToRgba(h.color, 0.55));
          gr.addColorStop(1, hexToRgba(h.color, 0));
          ctx.fillStyle = gr;
          ctx.beginPath();
          ctx.arc(h.x, h.y, r * 2.4, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = hexToRgba(h.color, op);
        ctx.beginPath();
        ctx.arc(h.x, h.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = hexToRgba("#f8fafc", op * 0.88);
        ctx.lineWidth = (h === hoveredNode || activeDomain === h.domain ? 2.2 : 1.5) / Math.sqrt(Math.max(0.7, zoom));
        ctx.stroke();
      }

      ctx.restore(); // exit world transform -> draw crisp screen-space labels!

      // 5. Screen-space crisp labels with collision avoidance & semantic zoom LOD
      const placed = [];
      function canPlace(x1, y1, x2, y2, pad) {
        if (x1 < 8 || x2 > viewW - 8 || y1 < 48 || y2 > viewH - 14) return false;
        for (let k = 0; k < placed.length; k++) {
          const b = placed[k];
          if (!(x2 + pad < b[0] || x1 - pad > b[2] || y2 + pad < b[1] || y1 - pad > b[3])) {
            return false;
          }
        }
        return true;
      }

      // 5a. Hub pill labels (always prioritized)
      ctx.font = "600 12px 'Geist', 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (let i = 0; i < DOMAINS.length; i++) {
        const h = nodes[i];
        if (!h) continue;
        const sc = worldToScreen(h.x, h.y);
        const hi = isNodeHighlighted(h);
        const op = focusMode ? (hi ? 1.0 : 0.24) : 0.96;
        const labelText = h.label + " · " + h.count;
        const tw = ctx.measureText(labelText).width;
        const pw = tw + 16;
        const ph = 22;
        const px = sc.x - pw / 2;
        const py = sc.y + h.r * zoom + 7;

        if (px + pw < 0 || px > viewW || py + ph < 0 || py > viewH) continue;
        placed.push([px, py, px + pw, py + ph]);

        ctx.save();
        ctx.globalAlpha = op;
        ctx.fillStyle = "rgba(17,19,27,0.88)";
        ctx.strokeStyle = hexToRgba(h.color, activeDomain === h.domain ? 0.95 : 0.58);
        ctx.lineWidth = activeDomain === h.domain ? 1.5 : 1;
        roundRect(ctx, px, py, pw, ph, 5);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#f8fafc";
        ctx.fillText(labelText, sc.x, py + ph / 2 + 0.5);
        ctx.restore();
      }

      // 5b. Semantic LOD article labels (more labels appear naturally as you zoom in!)
      const maxDomRank =
        zoom > 2.1 ? 999 :
        zoom > 1.55 ? 24 :
        zoom > 1.18 ? 10 :
        zoom > 0.88 ? 4 : 3;

      const labelCandidates = [];
      for (let i = DOMAINS.length; i < nodes.length; i++) {
        const n = nodes[i];
        const sc = worldToScreen(n.x, n.y);
        if (sc.x < -40 || sc.x > viewW + 40 || sc.y < 36 || sc.y > viewH + 20) continue;

        let priority = 0;
        if (n === hoveredNode) priority = 1000;
        else if (hoveredNode && adj.get(hoveredNode.id).has(n.id)) priority = 600 + n.rankScore;
        else if (searchQuery && matchedSet.has(n.id)) priority = 500 + n.rankScore;
        else if ((hoveredDomain || activeDomain) && n.domain === (hoveredDomain || activeDomain)) {
          if (n.domRank <= Math.max(maxDomRank + 8, 12)) priority = 300 + n.rankScore;
        } else if (!focusMode && n.domRank < maxDomRank) {
          priority = 100 + n.rankScore;
        }
        if (priority > 0) labelCandidates.push({ node: n, sx: sc.x, sy: sc.y, priority: priority });
      }

      labelCandidates.sort(function (a, b) { return b.priority - a.priority; });

      ctx.font = "500 10.5px 'Geist', 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const labelCap = zoom > 1.8 ? 90 : zoom > 1.25 ? 55 : 32;
      let shown = 0;

      for (let i = 0; i < labelCandidates.length && shown < labelCap; i++) {
        const item = labelCandidates[i];
        const n = item.node;
        const tw = ctx.measureText(n.label).width;
        const lx = item.sx;
        const ly = item.sy + n.r * zoom + 11;
        const x1 = lx - tw / 2;
        const y1 = ly - 7;
        const x2 = lx + tw / 2;
        const y2 = ly + 7;

        const mustShow = n === hoveredNode;
        if (!mustShow && !canPlace(x1, y1, x2, y2, 4)) continue;
        placed.push([x1, y1, x2, y2]);
        shown++;

        ctx.save();
        ctx.lineJoin = "round";
        ctx.lineWidth = 3.6;
        ctx.strokeStyle = "rgba(17,19,27,0.92)";
        ctx.strokeText(n.label, lx, ly);
        ctx.fillStyle = n === hoveredNode ? "#ffffff" : "rgba(226,232,240,0.90)";
        ctx.fillText(n.label, lx, ly);
        ctx.restore();
      }

      ctx.restore(); // exit dpr scale

      if (animatingCamera || alpha > 0.003 || isDraggingNode) {
        requestDraw();
      }
    }

    function roundRect(c, x, y, w, h, r) {
      c.beginPath();
      c.moveTo(x + r, y);
      c.arcTo(x + w, y, x + w, y + h, r);
      c.arcTo(x + w, y + h, x, y + h, r);
      c.arcTo(x, y + h, x, y, r);
      c.arcTo(x, y, x + w, y, r);
      c.closePath();
    }

    function requestDraw() {
      if (!rafId) rafId = window.requestAnimationFrame(draw);
    }

    function hitTest(sx, sy) {
      const w = screenToWorld(sx, sy);
      // Test hubs first (drawn on top)
      for (let i = 0; i < DOMAINS.length; i++) {
        const h = nodes[i];
        if (!h) continue;
        const hitR = Math.max(h.r + 5, 14 / zoom);
        if (Math.hypot(w.x - h.x, w.y - h.y) <= hitR) return h;
      }
      // Test article nodes (closest first)
      let best = null;
      let bestDist = Infinity;
      for (let i = DOMAINS.length; i < nodes.length; i++) {
        const n = nodes[i];
        const hitR = Math.max(n.r + 4, 9 / zoom);
        const dist = Math.hypot(w.x - n.x, w.y - n.y);
        if (dist <= hitR && dist < bestDist) {
          best = n;
          bestDist = dist;
        }
      }
      return best;
    }

    function updateTooltip(node, sx, sy) {
      if (!tooltip) return;
      if (!node || isDraggingNode) {
        tooltip.hidden = true;
        return;
      }
      if (node.kind === "hub") {
        const pct = totalPosts ? ((node.count / totalPosts) * 100).toFixed(1) : "0";
        tooltip.innerHTML =
          '<div class="obs-kg-tt-meta"><span class="obs-kg-dot" style="background:' + node.color + '"></span><span>DOMAIN HUB</span></div>' +
          '<div class="obs-kg-tt-title">' + escapeHtml(node.title) + "</div>" +
          '<div class="obs-kg-tt-sub">' + escapeHtml(node.en) + " · " + node.count + " 篇 (" + pct + "%)</div>" +
          '<div class="obs-kg-tt-hint">' + (activeDomain === node.domain ? "点击取消聚焦" : "点击聚焦该知识领域") + "</div>";
      } else {
        const tagsHtml = (node.tags || []).slice(0, 5).map(function (t) {
          return '<span class="obs-kg-tt-tag">#' + escapeHtml(t) + "</span>";
        }).join("");
        const linkNote = node.backlinks > 0 ? " · " + node.backlinks + " 篇关联" : "";
        tooltip.innerHTML =
          '<div class="obs-kg-tt-meta"><span class="obs-kg-dot" style="background:' + node.color + '"></span><span>' +
          escapeHtml(node.category) + " · " + escapeHtml(node.date) + linkNote + "</span></div>" +
          '<div class="obs-kg-tt-title">' + escapeHtml(node.title) + "</div>" +
          (tagsHtml ? '<div class="obs-kg-tt-tags">' + tagsHtml + "</div>" : "") +
          '<div class="obs-kg-tt-hint">点击打开文章 ↗ · 拖拽可调整布局</div>';
      }
      tooltip.hidden = false;

      // Keep tooltip inside canvas bounds
      const tw = tooltip.offsetWidth || 240;
      const th = tooltip.offsetHeight || 90;
      let tx = sx + 16;
      let ty = sy + 14;
      if (tx + tw > viewW - 12) tx = sx - tw - 16;
      if (ty + th > viewH - 12) ty = sy - th - 14;
      tx = Math.max(10, tx);
      ty = Math.max(52, ty);
      tooltip.style.transform = "translate(" + Math.round(tx) + "px," + Math.round(ty) + "px)";
    }

    function escapeHtml(s) {
      return String(s)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    function renderUIStats() {
      if (statsEl) {
        statsEl.textContent = totalPosts + " posts · " + backlinkCount + " backlinks";
      }
    }

    function renderGroupsPanel() {
      if (!groupsEl) return;
      const sorted = DOMAINS.slice().sort(function (a, b) {
        return (domainCounts[b.id] || 0) - (domainCounts[a.id] || 0);
      });
      groupsEl.innerHTML = sorted.map(function (d) {
        const cnt = domainCounts[d.id] || 0;
        const pct = totalPosts ? Math.round((cnt / totalPosts) * 100) : 0;
        return (
          '<button type="button" class="obs-kg-group-item" data-domain="' + d.id + '">' +
          '<span class="obs-kg-dot" style="background:' + d.color + '"></span>' +
          '<span class="obs-kg-group-name">' + escapeHtml(d.name) + "</span>" +
          '<span class="obs-kg-group-cnt">' + cnt + " (" + pct + "%)</span>" +
          "</button>"
        );
      }).join("");

      groupsEl.querySelectorAll(".obs-kg-group-item").forEach(function (btn) {
        const domId = btn.getAttribute("data-domain");
        btn.addEventListener("mouseenter", function () {
          hoveredDomain = domId;
          requestDraw();
        });
        btn.addEventListener("mouseleave", function () {
          hoveredDomain = null;
          requestDraw();
        });
        btn.addEventListener("click", function () {
          toggleDomainFocus(domId);
        });
      });
    }

    function toggleDomainFocus(domId) {
      if (activeDomain === domId) {
        activeDomain = null;
        fitView(true);
      } else {
        activeDomain = domId;
        const hub = nodes.find(function (n) { return n.kind === "hub" && n.domain === domId; });
        if (hub) focusWorldPoint(hub.x, hub.y, 1.35);
      }
      if (groupsEl) {
        groupsEl.querySelectorAll(".obs-kg-group-item").forEach(function (btn) {
          btn.classList.toggle("is-active", btn.getAttribute("data-domain") === activeDomain);
        });
      }
      requestDraw();
    }

    function applySearch(q) {
      searchQuery = q.trim().toLowerCase();
      matchedSet.clear();
      if (searchQuery) {
        nodes.forEach(function (n) {
          if (n.searchHay && n.searchHay.indexOf(searchQuery) !== -1) {
            matchedSet.add(n.id);
          }
        });
      }
      if (searchMeta) {
        if (searchQuery) {
          let postMatches = 0;
          nodes.forEach(function (n) {
            if (n.kind === "post" && matchedSet.has(n.id)) postMatches++;
          });
          searchMeta.textContent = postMatches + " 篇";
          searchMeta.hidden = false;
        } else {
          searchMeta.hidden = true;
        }
      }
      if (clearSearchBtn) clearSearchBtn.hidden = !searchQuery;
      requestDraw();
    }

    // Pointer events
    function getCanvasXY(evt) {
      const rect = canvas.getBoundingClientRect();
      return { x: evt.clientX - rect.left, y: evt.clientY - rect.top };
    }

    canvas.addEventListener("pointerdown", function (evt) {
      if (evt.button !== 0 && evt.pointerType === "mouse") return;
      canvas.setPointerCapture(evt.pointerId);
      const p = getCanvasXY(evt);
      pointerDownPos = p;
      lastPointerPos = p;
      pointerMoved = false;
      animatingCamera = false;

      const hit = hitTest(p.x, p.y);
      if (hit) {
        isDraggingNode = true;
        draggedNode = hit;
        canvas.style.cursor = "grabbing";
        updateTooltip(null, p.x, p.y);
        requestDraw();
      } else {
        isPanning = true;
        canvas.style.cursor = "grabbing";
      }
    });

    canvas.addEventListener("pointermove", function (evt) {
      const p = getCanvasXY(evt);
      const dx = p.x - lastPointerPos.x;
      const dy = p.y - lastPointerPos.y;
      if (Math.hypot(p.x - pointerDownPos.x, p.y - pointerDownPos.y) > 4) {
        pointerMoved = true;
      }

      if (isDraggingNode && draggedNode) {
        const w = screenToWorld(p.x, p.y);
        draggedNode.x = w.x;
        draggedNode.y = w.y;
        if (draggedNode.kind === "hub") {
          draggedNode.anchorX = w.x;
          draggedNode.anchorY = w.y;
        }
        alpha = Math.max(alpha, 0.35);
        requestDraw();
      } else if (isPanning) {
        camX -= dx / zoom;
        camY -= dy / zoom;
        targetCamX = camX;
        targetCamY = camY;
        requestDraw();
      } else {
        const hit = hitTest(p.x, p.y);
        if (hit !== hoveredNode) {
          hoveredNode = hit;
          canvas.style.cursor = hit ? "pointer" : "grab";
          requestDraw();
        }
        updateTooltip(hoveredNode, p.x, p.y);
      }

      lastPointerPos = p;
    });

    function finishPointer(evt) {
      const p = getCanvasXY(evt);
      const wasNode = draggedNode;
      if (isDraggingNode) {
        isDraggingNode = false;
        draggedNode = null;
        alpha = Math.max(alpha, 0.25);
        requestDraw();
      }
      isPanning = false;
      canvas.style.cursor = hoveredNode ? "pointer" : "grab";

      if (!pointerMoved && wasNode) {
        if (wasNode.kind === "hub") {
          toggleDomainFocus(wasNode.domain);
        } else if (wasNode.url) {
          if (evt.metaKey || evt.ctrlKey) {
            window.open(wasNode.url, "_blank", "noopener");
          } else {
            window.location.href = wasNode.url;
          }
        }
      } else if (!pointerMoved && !wasNode && activeDomain) {
        // Click empty background to clear domain filter
        toggleDomainFocus(activeDomain);
      }
    }

    canvas.addEventListener("pointerup", finishPointer);
    canvas.addEventListener("pointercancel", function () {
      isDraggingNode = false;
      draggedNode = null;
      isPanning = false;
      canvas.style.cursor = "grab";
    });
    canvas.addEventListener("pointerleave", function () {
      if (!isDraggingNode && !isPanning) {
        hoveredNode = null;
        updateTooltip(null, 0, 0);
        requestDraw();
      }
    });

    // Wheel zoom centered at pointer
    canvas.addEventListener("wheel", function (evt) {
      evt.preventDefault();
      animatingCamera = false;
      const p = getCanvasXY(evt);
      const before = screenToWorld(p.x, p.y);
      const factor = evt.deltaY < 0 ? 1.14 : 1 / 1.14;
      zoom = Math.max(0.42, Math.min(3.6, zoom * factor));
      targetZoom = zoom;
      const after = screenToWorld(p.x, p.y);
      camX += before.x - after.x;
      camY += before.y - after.y;
      targetCamX = camX;
      targetCamY = camY;
      requestDraw();
    }, { passive: false });

    // Toolbar controls
    root.querySelectorAll("[data-action]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const action = btn.getAttribute("data-action");
        if (action === "zoom-in") {
          focusWorldPoint(camX, camY, zoom * 1.32);
        } else if (action === "zoom-out") {
          focusWorldPoint(camX, camY, zoom / 1.32);
        } else if (action === "reset") {
          activeDomain = null;
          if (searchInput) searchInput.value = "";
          applySearch("");
          if (groupsEl) {
            groupsEl.querySelectorAll(".obs-kg-group-item").forEach(function (b) {
              b.classList.remove("is-active");
            });
          }
          fitView(true);
        } else if (action === "toggle-tags") {
          showTagEdges = !showTagEdges;
          btn.classList.toggle("is-active", showTagEdges);
          btn.textContent = showTagEdges ? "标签连线: 开" : "标签连线: 关";
          alpha = Math.max(alpha, 0.12);
          requestDraw();
        } else if (action === "fullscreen") {
          const isFs = root.classList.toggle("is-fullscreen");
          document.body.style.overflow = isFs ? "hidden" : "";
          btn.setAttribute("aria-pressed", String(isFs));
          btn.title = isFs ? "退出全屏 (Esc)" : "全屏浏览";
          setTimeout(function () {
            resize();
            fitView(true);
          }, 40);
        }
      });
    });

    if (groupsToggleBtn && groupsPanel) {
      groupsToggleBtn.addEventListener("click", function () {
        const collapsed = groupsPanel.classList.toggle("is-collapsed");
        groupsToggleBtn.textContent = collapsed ? "展开" : "收起";
      });
    }

    if (searchInput) {
      searchInput.addEventListener("input", function () {
        applySearch(searchInput.value);
      });
      searchInput.addEventListener("keydown", function (evt) {
        if (evt.key === "Enter" && searchQuery) {
          const best = nodes
            .filter(function (n) { return n.kind === "post" && matchedSet.has(n.id); })
            .sort(function (a, b) { return b.rankScore - a.rankScore; })[0];
          if (best) focusWorldPoint(best.x, best.y, Math.max(zoom, 1.55));
        } else if (evt.key === "Escape") {
          searchInput.value = "";
          applySearch("");
        }
      });
    }

    if (clearSearchBtn && searchInput) {
      clearSearchBtn.addEventListener("click", function () {
        searchInput.value = "";
        applySearch("");
        searchInput.focus();
      });
    }

    document.addEventListener("keydown", function (evt) {
      if (evt.key === "Escape" && root.classList.contains("is-fullscreen")) {
        root.classList.remove("is-fullscreen");
        document.body.style.overflow = "";
        setTimeout(function () {
          resize();
          fitView(true);
        }, 40);
      }
    });

    if (window.ResizeObserver) {
      const ro = new ResizeObserver(function () { resize(); });
      ro.observe(canvas.parentElement);
    } else {
      window.addEventListener("resize", resize);
    }

    resize();

    fetch(dataUrl)
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (data) {
        buildGraph(Array.isArray(data) ? data : []);
      })
      .catch(function (err) {
        if (statsEl) statsEl.textContent = "图谱加载失败: " + err.message;
      });
  }

  function boot() {
    document.querySelectorAll(".obs-kg-wrap").forEach(initGraph);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
