(() => {
  // src/client.js
  window.__ModuleLoader__.load({
    id: "dsh-devdesk",
    factory(require2) {
      const { createElement: h, useLayoutEffect, useRef } = require2("react");
      return {
        inject: ["slots", "connection"],
        apply(ctx) {
          const channel = crypto.randomUUID();
          const methods = /* @__PURE__ */ new Set(["info", "run", "loadNotes", "saveNotes", "loadIdeas", "saveIdeas"]);
          const controllers = /* @__PURE__ */ new Set();
          let frame;
          let dirty = false;
          let disposed = false;
          const origin = location.origin;
          const onMessage = async (event) => {
            const data = event.data;
            if (disposed || !frame || event.source !== frame.contentWindow || event.origin !== origin || data?.channel !== channel) return;
            if (data.type === "devdesk:dirty") {
              dirty = data.dirty === true;
              return;
            }
            if (data.type !== "devdesk:request" || !Number.isSafeInteger(data.id) || !methods.has(data.method) || !Array.isArray(data.args)) return;
            if (controllers.size >= 32) {
              frame.contentWindow.postMessage({ type: "devdesk:response", channel, id: data.id, error: "Too many pending DevDesk requests" }, origin);
              return;
            }
            const controller = new AbortController();
            controllers.add(controller);
            let response;
            try {
              const result = await ctx.connection.rpc.call("/devdesk-rpc", data.method, { args: data.args }, controller.signal);
              response = result.ok ? { result: result.value } : { error: result.error.message };
            } catch (error) {
              response = { error: error.message || "DSH connection failed" };
            } finally {
              controllers.delete(controller);
            }
            if (!disposed) frame.contentWindow.postMessage({ type: "devdesk:response", channel, id: data.id, ...response }, origin);
          };
          const onClose = (event) => {
            if (dirty) {
              event.preventDefault();
              event.returnValue = "";
            }
          };
          ctx.effect(() => {
            window.addEventListener("message", onMessage);
            window.addEventListener("beforeunload", onClose);
            return () => {
              disposed = true;
              window.removeEventListener("message", onMessage);
              window.removeEventListener("beforeunload", onClose);
              controllers.forEach((controller) => controller.abort());
              frame?.remove();
            };
          }, "devdesk: client bridge");
          function Panel() {
            const anchor = useRef(null);
            useLayoutEffect(() => {
              if (!frame) {
                frame = document.createElement("iframe");
                frame.title = "DevDesk DSH";
                frame.src = new URL(`./api/devdesk/page#channel=${encodeURIComponent(channel)}`, document.baseURI).href;
                frame.allow = "clipboard-read; clipboard-write; display-capture";
                frame.referrerPolicy = "no-referrer";
                Object.assign(frame.style, { position: "fixed", border: "0", zIndex: "10", background: "#f7f8fa" });
                document.body.append(frame);
              }
              frame.style.display = "block";
              const position = () => {
                const box = anchor.current?.getBoundingClientRect();
                if (!box) return;
                Object.assign(frame.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
              };
              const observer = new ResizeObserver(position);
              observer.observe(anchor.current);
              window.addEventListener("resize", position);
              window.addEventListener("scroll", position, true);
              position();
              return () => {
                observer.disconnect();
                window.removeEventListener("resize", position);
                window.removeEventListener("scroll", position, true);
                frame.style.display = "none";
                frame.contentWindow.postMessage({ type: "devdesk:flush", channel }, origin);
              };
            }, []);
            return h("div", { ref: anchor, style: { width: "100%", height: "100%", minHeight: "360px" } });
          }
          ctx.slots.inject("main", () => ctx.slots.register({ name: "main", key: "devdesk" }, Panel));
          ctx.slots.inject("sidebar.panellist", () => ctx.slots.register(
            { name: "sidebar.panellist", id: "devdesk", label: "DevDesk", order: 90 },
            () => h("span", { "aria-hidden": true, style: { fontWeight: 700, fontSize: 15 } }, "{}")
          ));
        }
      };
    }
  });
})();
