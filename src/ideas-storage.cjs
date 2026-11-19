'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { emptyIdeas, validateIdeas, MAX_BYTES } = require('./ideas-data.cjs');

function createIdeasStorage(dataDir) {
  const file = path.join(dataDir, 'ideas.json');
  const backup = path.join(dataDir, 'ideas.backup.json');
  let loaded = false;
  function readFile() {
    if (fs.statSync(file).size > MAX_BYTES * 2) throw new Error('灵感文件过大');
    return validateIdeas(JSON.parse(fs.readFileSync(file, 'utf8')));
  }
  return {
    load() {
      loaded = false;
      try {
        const data = fs.existsSync(file) ? readFile() : emptyIdeas();
        loaded = true;
        return data;
      } catch {
        throw new Error('灵感文件无法读取，未覆盖原文件。请检查 data/ideas.json 或 ideas.backup.json。');
      }
    },
    save(data) {
      if (!loaded) throw new Error('请先成功读取灵感数据，再保存');
      const value = validateIdeas(data);
      // Never back up a newly corrupted original over the last known good backup.
      if (fs.existsSync(file)) readFile();
      const temporary = path.join(dataDir, `.ideas-${crypto.randomUUID()}.tmp`);
      try {
        const fd = fs.openSync(temporary, 'wx');
        try {
          fs.writeFileSync(fd, JSON.stringify(value, null, 2), 'utf8');
          fs.fsyncSync(fd);
        } finally { fs.closeSync(fd); }
        if (fs.existsSync(file)) fs.copyFileSync(file, backup);
        fs.renameSync(temporary, file);
        return { ok: true };
      } finally {
        if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
      }
    }
  };
}
module.exports = { createIdeasStorage };
