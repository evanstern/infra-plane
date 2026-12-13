// An in-process ssh2 SFTP server on loopback, shared by the host-ssh transport tests and the
// server-level proxy host access test (spec 105). It accepts one test client key and holds its
// files in memory. No other host is contacted.
import { Server, utils } from "ssh2";
import { fixedEd25519Key } from "./fixed-keys.js";

export const hostKey = fixedEd25519Key(0x21);
export const otherHostKey = fixedEd25519Key(0x22);
export const clientKey = fixedEd25519Key(0x23);

export const blobOf = (publicKey: string): Buffer => {
  const parsed = utils.parseKey(publicKey);
  if (parsed instanceof Error) throw parsed;
  const k = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!k) throw new Error("no key");
  return k.getPublicSSH();
};

export interface Running {
  readonly port: number;
  readonly files: Map<string, string>;
  readonly ops: string[];
  close(): Promise<void>;
}

export const startSftp = (): Promise<Running> =>
  new Promise((resolve) => {
    const files = new Map<string, string>();
    const ops: string[] = [];
    const authorized = blobOf(clientKey.public);
    const { STATUS_CODE } = utils.sftp;
    const server = new Server({ hostKeys: [hostKey.private] }, (client) => {
      client.on("authentication", (ctx) => {
        if (ctx.method === "publickey" && ctx.key.data.equals(authorized)) return ctx.accept();
        ctx.reject(["publickey"]);
      });
      client.on("ready", () => {
        client.on("session", (accept) => {
          const session = accept();
          session.on("sftp", (acceptSftp) => {
            const sftp = acceptSftp();
            let next = 1;
            const handles = new Map<
              number,
              { path: string; write: boolean; data: Buffer; dir: boolean; sent: boolean }
            >();
            const attrs = (size: number) => ({
              mode: 0o100644,
              uid: 0,
              gid: 0,
              size,
              atime: 0,
              mtime: 0,
            });
            const h = (b: Buffer) => handles.get(Number(b.toString()));
            sftp.on("REALPATH", (id, p) =>
              sftp.name(id, [{ filename: p, longname: p, attrs: attrs(0) }]),
            );
            sftp.on("OPEN", (id, path, flags) => {
              const write = (flags & 0x2) !== 0;
              const n = next++;
              if (!write && !files.has(path)) return sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
              handles.set(n, {
                path,
                write,
                data: Buffer.from(write ? "" : (files.get(path) ?? "")),
                dir: false,
                sent: false,
              });
              ops.push(`open ${write ? "w" : "r"} ${path}`);
              sftp.handle(id, Buffer.from(String(n)));
            });
            sftp.on("WRITE", (id, handle, offset, data) => {
              const x = h(handle);
              if (!x) return sftp.status(id, STATUS_CODE.FAILURE);
              x.data = Buffer.concat([x.data.subarray(0, offset), data]);
              sftp.status(id, STATUS_CODE.OK);
            });
            sftp.on("FSTAT", (id, handle) => {
              const x = h(handle);
              if (!x) return sftp.status(id, STATUS_CODE.FAILURE);
              sftp.attrs(id, attrs(x.data.length));
            });
            sftp.on("READ", (id, handle, offset, len) => {
              const x = h(handle);
              if (!x || offset >= x.data.length) return sftp.status(id, STATUS_CODE.EOF);
              sftp.data(id, x.data.subarray(offset, offset + len));
            });
            sftp.on("CLOSE", (id, handle) => {
              const x = h(handle);
              if (x?.write) files.set(x.path, x.data.toString("utf8"));
              handles.delete(Number(handle.toString()));
              sftp.status(id, STATUS_CODE.OK);
            });
            sftp.on("OPENDIR", (id, path) => {
              const n = next++;
              handles.set(n, { path, write: false, data: Buffer.alloc(0), dir: true, sent: false });
              ops.push(`opendir ${path}`);
              sftp.handle(id, Buffer.from(String(n)));
            });
            sftp.on("READDIR", (id, handle) => {
              const x = h(handle);
              if (!x || x.sent) return sftp.status(id, STATUS_CODE.EOF);
              x.sent = true;
              const names = [...files.keys()]
                .filter((p) => p.startsWith(`${x.path}/`))
                .map((p) => p.slice(x.path.length + 1))
                .filter((n) => !n.includes("/"));
              sftp.name(
                id,
                names.map((n) => ({
                  filename: n,
                  longname: n,
                  attrs: attrs(files.get(`${x.path}/${n}`)?.length ?? 0),
                })),
              );
            });
            sftp.on("RENAME", (id, from, to) => {
              ops.push(`rename ${from} ${to}`);
              const c = files.get(from);
              if (c === undefined) return sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
              files.set(to, c);
              files.delete(from);
              sftp.status(id, STATUS_CODE.OK);
            });
            sftp.on("REMOVE", (id, path) => {
              ops.push(`remove ${path}`);
              if (!files.delete(path)) return sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
              sftp.status(id, STATUS_CODE.OK);
            });
          });
        });
      });
      client.on("error", () => {});
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({ port, files, ops, close: () => new Promise<void>((r) => server.close(() => r())) });
    });
  });
