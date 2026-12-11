/** Keadaan CHR palsu (keluaran `print terse`) saat skenario vlan-pelanggan sudah dikonfigurasi benar. */
export const VLAN_OK = {
  '/interface bridge print terse': '0 R name=bridge-pelanggan mtu=auto vlan-filtering=yes protocol-mode=rstp',
  '/interface bridge port print terse': '0 interface=ether2 bridge=bridge-pelanggan pvid=20 horizon=none',
  '/interface bridge vlan print terse': '0 bridge=bridge-pelanggan tagged=bridge-pelanggan untagged=ether2 vlan-ids=20 current-tagged=bridge-pelanggan',
  '/interface vlan print terse': '0 R name=vlan20 mtu=1500 vlan-id=20 interface=bridge-pelanggan',
  '/ip address print terse': '0 address=10.20.0.1/24 network=10.20.0.0 interface=vlan20 actual-interface=vlan20',
};
