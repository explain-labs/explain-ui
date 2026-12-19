import { afterEach, describe, expect, it, vi } from "vitest";

// Loading another patient disposes the renderer while init() is still waiting. Pixi is replaced by a
// stand-in whose waits are released by the test, and which, like Pixi, can't be destroyed before its init is done.
const pixi = vi.hoisted(() => ({ appInit: () => {}, assets: () => {}, destroyed: 0 }));
vi.mock("pixi.js", () => ({
  Application: class {
    canvas = {};
    screen = { width: 400, height: 300 };
    ticker = { add() {}, maxFPS: 0 };
    stage: any = null;
    init() {
      return new Promise<void>((done) => {
        pixi.appInit = () => {
          this.stage = { on() {} };
          done();
        };
      });
    }
    destroy() {
      if (!this.stage) throw new TypeError("this._cancelResize is not a function");
      this.stage = null;
      pixi.destroyed++;
    }
  },
  Assets: { load: () => new Promise<void>((done) => (pixi.assets = done)) },
}));
import { DiagramRenderer } from "./DiagramRenderer";

const start = () => {
  const el = { appendChild: vi.fn(), addEventListener: vi.fn(), clientWidth: 400, clientHeight: 300 };
  const r = new DiagramRenderer(el as any, { components: {} });
  return { el, r, init: r.init() };
};

describe("disposing a diagram while it starts", () => {
  afterEach(() => void (pixi.destroyed = 0));

  it("waits for Pixi before destroying it, and adds no canvas", async () => {
    const { el, r, init } = start();
    expect(() => r.dispose()).not.toThrow();
    expect(pixi.destroyed).toBe(0);
    pixi.appInit();
    expect(await init).toBe(false);
    expect(el.appendChild).not.toHaveBeenCalled();
    expect(pixi.destroyed).toBe(1);
  });
  it("builds nothing when disposed while the sprites load", async () => {
    const { el, r, init } = start();
    pixi.appInit();
    await vi.waitFor(() => expect(el.appendChild).toHaveBeenCalled());
    r.dispose();
    pixi.assets();
    expect(await init).toBe(false);
    expect(pixi.destroyed).toBe(1);
  });
});
