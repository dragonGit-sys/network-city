import { Client } from 'ssh2';

/**
 * Koneksi SSH yang tetap terbuka; tiap perintah memakai channel exec baru.
 * RouterOS memperlambat lalu menolak login yang datang beruntun, jadi satu sesi lab
 * memakai satu koneksi. Bila koneksi putus, perintah berikutnya menyambung ulang.
 */
export function createSshConnection(config) {
  let client = null;
  let ready = null;

  function connect() {
    if (ready) return ready;
    client = new Client();
    const current = client;
    ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        current.end();
        reject(new Error('Waktu habis menyambung ke CHR.'));
      }, Math.min(config.execTimeoutMs, 10_000));
      current
        .on('ready', () => {
          clearTimeout(timer);
          resolve(current);
        })
        .on('error', (err) => {
          clearTimeout(timer);
          reject(err);
        })
        .on('close', () => {
          if (client === current) {
            client = null;
            ready = null;
          }
        })
        .connect({
          host: config.host,
          port: config.port,
          username: config.username,
          password: config.password,
          readyTimeout: 8000,
          keepaliveInterval: 15_000,
          hostVerifier: () => true, // lab lokal host-only; kunci host berubah setiap restore snapshot
        });
    });
    ready.catch(() => {
      if (client === current) {
        client = null;
        ready = null;
      }
    });
    return ready;
  }

  async function exec(command, timeoutMs = config.execTimeoutMs) {
    const conn = await connect();
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (fn, value) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        fn(value);
      };
      const timer = setTimeout(() => {
        close(); // channel macet: buang koneksinya
        finish(reject, new Error('Waktu habis menunggu CHR.'));
      }, timeoutMs);
      conn.exec(command, (err, stream) => {
        if (err) {
          close();
          return finish(reject, err);
        }
        let stdout = '';
        let stderr = '';
        let code = null;
        stream
          .on('exit', (c) => { code = c; })
          .on('close', () => finish(resolve, { stdout, stderr, code }))
          .on('data', (d) => { stdout += d; });
        stream.stderr.on('data', (d) => { stderr += d; });
      });
    });
  }

  function close() {
    const c = client;
    client = null;
    ready = null;
    c?.end();
  }

  return { exec, close };
}

/**
 * Jalankan satu perintah RouterOS lewat SSH exec.
 * Satu koneksi per perintah: sederhana dan tahan terhadap CHR yang baru reboot.
 * @returns {Promise<{stdout:string, stderr:string, code:number|null}>}
 */
export function sshExec(config, command, timeoutMs = config.execTimeoutMs) {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      conn.end();
      fn(value);
    };
    const timer = setTimeout(() => finish(reject, new Error('Waktu habis menunggu CHR.')), timeoutMs);

    conn
      .on('ready', () => {
        conn.exec(command, (err, stream) => {
          if (err) return finish(reject, err);
          let stdout = '';
          let stderr = '';
          let code = null;
          stream
            .on('exit', (c) => { code = c; })
            .on('close', () => finish(resolve, { stdout, stderr, code }))
            .on('data', (d) => { stdout += d; });
          stream.stderr.on('data', (d) => { stderr += d; });
        });
      })
      .on('error', (err) => finish(reject, err))
      .connect({
        host: config.host,
        port: config.port,
        username: config.username,
        password: config.password,
        readyTimeout: Math.min(timeoutMs, 8000),
        hostVerifier: () => true, // lab lokal host-only; kunci host berubah setiap restore snapshot
      });
  });
}
