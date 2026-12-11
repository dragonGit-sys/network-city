import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCommand, tokenize } from '../server/lab/guard.mjs';

const ok = (cmd) => assert.equal(checkCommand(cmd).ok, true, `harus lolos: ${cmd}`);
const bad = (cmd) => assert.equal(checkCommand(cmd).ok, false, `harus ditolak: ${cmd}`);

test('tokenize menormalkan slash dan spasi', () => {
  assert.deepEqual(tokenize('/ip/address  Print'), ['ip', 'address', 'print']);
});

test('perintah konfigurasi umum lolos', () => {
  ok('/ip address print');
  ok('/ip address add address=10.20.0.1/24 interface=bridge-pelanggan');
  ok('/interface bridge add name=br1 vlan-filtering=yes');
  ok('/interface vlan add name=vlan20 vlan-id=20 interface=ether2');
  ok('/ppp secret add name=budi password=x profile=20M');
  ok('/queue simple add name=budi target=10.0.0.2/32 max-limit=20M/20M');
  ok('/ip firewall filter add chain=forward src-address=1.2.3.4 action=drop');
  ok('/tool mac-server set allowed-interface-list=none');
  ok('/ip service disable telnet,ftp,www');
  ok('/system identity print');
});

test('menu di luar daftar izin ditolak', () => {
  bad('/system reset-configuration');
  bad('/system reboot');
  bad('/system script add name=x source=y');
  bad('/tool fetch url=http://x');
  bad('/file print');
  bad('/import file-name=x.rsc');
  bad(':put hello');
});

test('user: hanya print dan set nama non-lindung', () => {
  ok('/user print');
  ok('/user set teknisi password=Kuat123');
  bad('/user set lab password=x');
  bad('/user set admin password=x');
  bad('/user set [find] password=x');
  bad('/user add name=x group=full');
  bad('/user remove lab');
});

test('manajemen lab dilindungi', () => {
  bad('/interface set ether1 disabled=yes');
  bad('/ip address add address=192.168.56.99/24 interface=ether2');
  ok('/interface print');
  bad('/ip service disable ssh');
  bad('/ip service disable [find]');
  bad('/ip service disable 3');
  bad('/ip firewall filter add chain=input action=drop');
  ok('/ip firewall filter add chain=input action=drop src-address=1.2.3.4');
});

test('karakter berbahaya dan batas panjang', () => {
  bad('/ip address print; /system reset-configuration');
  bad('/ip address print\n/user print');
  bad('/ip address print `x`');
  bad('/ip address print where [/user print]');
  bad('/export file=x');
  bad(`/ip address add comment=${'a'.repeat(500)}`);
  bad('');
  bad('ip address print');
});

test('ping selalu dibatasi count', () => {
  assert.equal(checkCommand('/ping 8.8.8.8').command, '/ping 8.8.8.8 count=4');
  assert.equal(checkCommand('/ping 8.8.8.8 count=2').command, '/ping 8.8.8.8 count=2');
});
