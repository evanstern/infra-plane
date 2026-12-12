// The slice of the noVNC RFB client this app uses (spec 062). noVNC ships no types.
declare module "@novnc/novnc" {
  interface RfbOptions {
    /** Websocket subprotocols; the server speaks `binary`. */
    wsProtocols?: string[];
    /** Absent: no credentials are ever supplied. */
    credentials?: { username?: string; password?: string; target?: string };
    shared?: boolean;
  }
  export default class RFB extends EventTarget {
    constructor(target: HTMLElement, urlOrChannel: string, options?: RfbOptions);
    scaleViewport: boolean;
    resizeSession: boolean;
    clipViewport: boolean;
    focusOnClick: boolean;
    viewOnly: boolean;
    disconnect(): void;
    focus(): void;
  }
}
