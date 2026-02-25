type PluginMessage =
  | { type: "search-source"; name: string }
  | { type: "search-target"; name: string }
  | { type: "get-variants"; id: string }
  | { type: "get-reactions"; id: string }
  | { type: "check-duplicate"; sourceId: string; targetId: string }
  | { type: "connect"; sourceId: string; targetId: string }
  | { type: "close" };

interface VariantProps {
  [key: string]: string;
}

interface VariantItem {
  id: string;
  name: string;
  props: VariantProps;
}

interface VariantInfo {
  variants: VariantItem[];
  currentProps: VariantProps;
  componentSetName: string;
}

interface SearchResult {
  id: string;
  name: string;
  type: string;
  hasVariants: boolean;
}

figma.showUI(__html__, { width: 380, height: 560 });

figma.ui.onmessage = async (msg: PluginMessage) => {
  if (msg.type === "search-source") {
    const results = searchNodes(msg.name);
    figma.ui.postMessage({ type: "source-results", results });
  }

  if (msg.type === "search-target") {
    const results = searchNodes(msg.name, true);
    figma.ui.postMessage({ type: "target-results", results });
  }

  if (msg.type === "get-variants") {
    const node = figma.getNodeById(msg.id);
    if (!node) return;

    let variantInfo: VariantInfo | null = null;

    if (node.type === "INSTANCE" && node.mainComponent) {
      const parent = node.mainComponent.parent;
      if (parent && parent.type === "COMPONENT_SET") {
        // It's a component with variants
        const variants: VariantItem[] = parent.children.map((c) => {
          const props: VariantProps = {};
          c.name.split(", ").forEach((pair) => {
            const [key, val] = pair.split("=");
            if (key && val) props[key.trim()] = val.trim();
          });
          return { id: c.id, name: c.name, props };
        });
        // Get current variant props
        const currentProps: VariantProps = {};
        node.mainComponent.name.split(", ").forEach((pair) => {
          const [key, val] = pair.split("=");
          if (key && val) currentProps[key.trim()] = val.trim();
        });
        variantInfo = { variants, currentProps, componentSetName: parent.name };
      }
    } else if (
      node.type === "COMPONENT" &&
      node.parent &&
      node.parent.type === "COMPONENT_SET"
    ) {
      const parent = node.parent;
      const variants: VariantItem[] = parent.children.map((c) => {
        const props: VariantProps = {};
        c.name.split(", ").forEach((pair) => {
          const [key, val] = pair.split("=");
          if (key && val) props[key.trim()] = val.trim();
        });
        return { id: c.id, name: c.name, props };
      });
      const currentProps: VariantProps = {};
      node.name.split(", ").forEach((pair) => {
        const [key, val] = pair.split("=");
        if (key && val) currentProps[key.trim()] = val.trim();
      });
      variantInfo = { variants, currentProps, componentSetName: parent.name };
    }

    figma.ui.postMessage({ type: "variant-info", id: msg.id, variantInfo });
  }

  if (msg.type === "get-reactions") {
    const node = figma.getNodeById(msg.id);
    const count = node && "reactions" in node ? node.reactions.length : 0;
    figma.ui.postMessage({ type: "existing-reactions", count });
  }

  if (msg.type === "check-duplicate") {
    const sourceNode = figma.getNodeById(msg.sourceId);
    const targetNode = figma.getNodeById(msg.targetId);
    if (sourceNode && targetNode && "reactions" in sourceNode) {
      const duplicate = sourceNode.reactions.some(
        (r) =>
          r.action?.type === "NODE" &&
          r.action?.destinationId === msg.targetId &&
          r.trigger?.type === "ON_CLICK",
      );
      if (duplicate) {
        figma.ui.postMessage({
          type: "duplicate-warning",
          sourceName: sourceNode.name,
          targetName: targetNode.name,
        });
      }
    }
  }

  if (msg.type === "connect") {
    const sourceNode = figma.getNodeById(msg.sourceId);
    const targetNode = figma.getNodeById(msg.targetId);

    if (!sourceNode || !targetNode) {
      figma.ui.postMessage({
        type: "error",
        message: "Could not find source or target node.",
      });
      return;
    }

    // Check if target is a valid destination (frame, component, etc.)
    if (
      !["FRAME", "COMPONENT", "COMPONENT_SET", "GROUP", "INSTANCE"].includes(
        targetNode.type,
      )
    ) {
      figma.ui.postMessage({
        type: "error",
        message: "Target must be a Frame or Component.",
      });
      return;
    }

    if (!("reactions" in sourceNode)) {
      figma.ui.postMessage({ type: "error", message: "Source node does not support reactions." });
      return;
    }

    try {
      const reaction: Reaction = {
        action: {
          type: "NODE",
          destinationId: msg.targetId,
          navigation: "NAVIGATE",
          transition: null,
          preserveScrollPosition: false,
        },
        trigger: { type: "ON_CLICK" },
      };

      // Get existing reactions and add the new one
      const existing = sourceNode.reactions ?? [];
      sourceNode.reactions = [...existing, reaction];

      figma.ui.postMessage({
        type: "success",
        message: `✓ Linked "${sourceNode.name}" → "${targetNode.name}" on click.`,
      });
    } catch (e) {
      figma.ui.postMessage({ type: "error", message: `Failed: ${(e as Error).message}` });
    }
  }

  if (msg.type === "close") figma.closePlugin();
};

function searchNodes(name: string, framesOnly = false): SearchResult[] {
  const results: SearchResult[] = [];
  const lowerName = name.toLowerCase().trim();

  function walk(node: SceneNode): void {
    if (node.name.toLowerCase().includes(lowerName)) {
      if (
        !framesOnly ||
        ["FRAME", "COMPONENT", "COMPONENT_SET", "GROUP", "INSTANCE"].includes(
          node.type,
        )
      ) {
        results.push({
          id: node.id,
          name: node.name,
          type: node.type,
          hasVariants:
            (node.type === "INSTANCE" &&
              node.mainComponent?.parent?.type === "COMPONENT_SET") ||
            (node.type === "COMPONENT" &&
              node.parent?.type === "COMPONENT_SET"),
        });
      }
    }
    if ("children" in node) {
      node.children.forEach(walk);
    }
  }

  figma.currentPage.children.forEach(walk);
  return results.slice(0, 30); // Limit results
}
