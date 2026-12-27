/**
 * Miapos Universal Thermal Printer (v2.38)
 * Jalur cetak berurutan: Native Capacitor BLE (@capacitor-community/bluetooth-le)
 * → Web Bluetooth (browser) → RawBT Intent (Bluetooth Classic/SPP).
 * Discovery Service & Characteristic DINAMIS (semua UUID) — memperbaiki error
 * "tidak ada characteristic print yang ditemukan" pada printer murah/lama.
 * Chunk 20 byte + jeda 20ms agar buffer printer kecil tidak macet.
 */
class MiaposThermalPrinter {
  constructor() {
    this.deviceId = null;
    this.serviceUuid = null;
    this.characteristicUuid = null;
    this.webDevice = null;
    this.webCharacteristic = null;

    this.knownServices = [
      '000018f0-0000-1000-8000-00805f9b34fb',
      'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
      '49535343-fe7d-4ae5-8fa9-9fafd205e455',
      '0000ff00-0000-1000-8000-00805f9b34fb',
      '0000ffe0-0000-1000-8000-00805f9b34fb',
      '0000fee7-0000-1000-8000-00805f9b34fb',
      'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f'
    ];
  }

  getBlePlugin() {
    return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.BluetoothLe
      ? window.Capacitor.Plugins.BluetoothLe
      : null;
  }

  // ----- simpan/ambil deviceId per nama printer (reconnect senyap, tanpa dialog) -----
  _devKey(name) { return 'miapos-ble-dev-' + String(name || 'default').slice(0, 40); }
  saveDeviceId(name) {
    try { localStorage.setItem(this._devKey(name), this.deviceId || ''); } catch (e) {}
  }
  loadDeviceId(name) {
    try { return localStorage.getItem(this._devKey(name)) || null; } catch (e) { return null; }
  }

  async connectNativeBle(preferName) {
    const BleClient = this.getBlePlugin();
    if (!BleClient) return false;

    await BleClient.initialize({ androidNeverForLocation: true });

    if (!this.deviceId) {
      // reconnect senyap ke printer tersimpan (tanpa dialog)
      const savedId = this.loadDeviceId(preferName);
      if (savedId) this.deviceId = savedId;
    }
    if (!this.deviceId) {
      const device = await BleClient.requestDevice({
        optionalServices: this.knownServices
      });
      this.deviceId = device.deviceId;
      this.saveDeviceId(preferName);
    }

    try {
      await BleClient.connect(this.deviceId, () => {
        this.serviceUuid = null;
        this.characteristicUuid = null;
      });
    } catch (e) {
      // deviceId tersimpan tapi printer ganti/pariing habis → minta pilih ulang
      this.deviceId = null;
      const device = await BleClient.requestDevice({ optionalServices: this.knownServices });
      this.deviceId = device.deviceId;
      this.saveDeviceId(preferName);
      await BleClient.connect(this.deviceId, () => {
        this.serviceUuid = null;
        this.characteristicUuid = null;
      });
    }

    // Jeda 400ms agar Android lama selesai discovery GATT services
    await new Promise(r => setTimeout(r, 400));

    const servicesResult = await BleClient.getServices(this.deviceId);
    const services = servicesResult.services || servicesResult || [];

    for (const srv of services) {
      const chars = srv.characteristics || [];
      for (const ch of chars) {
        const props = ch.properties || {};
        if (props.write || props.writeWithoutResponse) {
          this.serviceUuid = srv.uuid;
          this.characteristicUuid = ch.uuid;
          return true;
        }
      }
    }

    throw new Error("Printer terhubung, tetapi tidak ditemukan characteristic tulis (write).");
  }

  async writeNativeBle(uint8Array) {
    const BleClient = this.getBlePlugin();
    if (!this.deviceId || !this.serviceUuid || !this.characteristicUuid) {
      await this.connectNativeBle();
    }

    const chunkSize = 20;
    for (let i = 0; i < uint8Array.length; i += chunkSize) {
      const chunk = uint8Array.slice(i, i + chunkSize);
      const dataView = new DataView(chunk.buffer);
      try {
        await BleClient.writeWithoutResponse(
          this.deviceId,
          this.serviceUuid,
          this.characteristicUuid,
          dataView
        );
      } catch (e) {
        await BleClient.write(
          this.deviceId,
          this.serviceUuid,
          this.characteristicUuid,
          dataView
        );
      }
      await new Promise(r => setTimeout(r, 20));
    }
  }

  async connectWebBle() {
    if (!navigator.bluetooth) {
      throw new Error("Bluetooth tidak didukung di perangkat/browser ini.");
    }

    if (this.webDevice && this.webDevice.gatt.connected && this.webCharacteristic) {
      return true;
    }

    this.webDevice = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: this.knownServices
    });

    const server = await this.webDevice.gatt.connect();
    await new Promise(r => setTimeout(r, 350));

    const services = await server.getPrimaryServices();
    for (const service of services) {
      try {
        const chars = await service.getCharacteristics();
        for (const char of chars) {
          if (char.properties.write || char.properties.writeWithoutResponse) {
            this.webCharacteristic = char;
            return true;
          }
        }
      } catch (e) {
        continue;
      }
    }
    throw new Error("Tidak ada characteristic print yang ditemukan pada printer.");
  }

  async writeWebBle(uint8Array) {
    if (!this.webCharacteristic) {
      await this.connectWebBle();
    }

    const chunkSize = 20;
    for (let i = 0; i < uint8Array.length; i += chunkSize) {
      const chunk = uint8Array.slice(i, i + chunkSize);
      if (this.webCharacteristic.properties.writeWithoutResponse) {
        await this.webCharacteristic.writeValueWithoutResponse(chunk);
      } else {
        await this.webCharacteristic.writeValue(chunk);
      }
      await new Promise(r => setTimeout(r, 20));
    }
  }

  // Jalur terakhir: printer Bluetooth Classic (SPP) murni → app RawBT
  // Return true kalau intent terkirim, false kalau RawBT tidak terpasang/gagal.
  printViaRawBT(rawText) {
    try {
      const base64Data = btoa(unescape(encodeURIComponent(rawText)));
      const url = "rawbt:base64," + base64Data;
      let alive = true;
      const t0 = Date.now();
      try { window.__miaposRawBTPing = t0; } catch (e) {}
      try { window.location.href = url; } catch (e) { return false; }
      // WebView tetap hidup kalau intent GAGAL — deteksi dan laporkan
      return new Promise(function (resolve) {
        setTimeout(function () {
          let ok = false;
          try { ok = window.__miaposRawBTPing !== t0 || document.visibilityState === 'hidden'; } catch (e) { ok = false; }
          resolve(ok);
        }, 1200);
      });
    } catch (e) {
      return false;
    }
  }

  // text = nota ESC/POS (init + feed ditambahkan di sini)
  async printText(rawText, preferName) {
    const ESC_INIT = "\x1B\x40";
    const ESC_FEED = "\n\n\n\n";
    const fullPayload = ESC_INIT + rawText + ESC_FEED;
    const bytes = new TextEncoder().encode(fullPayload);

    const nativeBle = this.getBlePlugin();
    if (nativeBle) {
      await this.writeNativeBle(bytes);
      return 'native-ble';
    }

    await this.writeWebBle(bytes);
    return 'web-ble';
  }
}

window.miaposPrinter = new MiaposThermalPrinter();
