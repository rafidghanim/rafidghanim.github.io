---
layout: post
title: "GEMASTIK Divisi II Reverse Engineering Qual 2026"
description: "Writeup lengkap kategori Reverse Engineering babak penyisihan GEMASTIK XIX Divisi II 2026: Dot Matrix, hexlock, Matematika Menyenangkan Bukan, dan wraith."
date: 2026-12-20 00:00:00 +0700
categories: [writeup, ctf]
tags: [reversing, gemastik, vm, anti-debug, garble, go, rust, tauri, aes-gcm, gdb]
author: rafidghanim
image: /assets/img/gemastik-div-ii/logo_div_ii.png
toc: true
mermaid: true
---

# GEMASTIK Divisi II Reverse Engineering Qual 2026

Di tulisan ini saya mencoba *upsolve* soal-soal Reverse Engineering babak penyisihan GEMASTIK XIX Divisi II 2026, untuk semua challenge yang berhasil diselesaikan selain *Elemverse*.

---

## Overview

| Keterangan | Nilai |
| --- | --- |
| Event | GEMASTIK XIX: Keamanan Siber (Penyisihan) |
| Divisi | Divisi II |
| Kategori | Reverse Engineering |
| Format Flag | `GEMASTIK19{...}` |

## Daftar Challenge

| Challenge | Kategori | Difficulty | Poin | Author |
| --- | --- | --- | --- | --- |
| Dot Matrix | Reverse | Hard | 500 | - |
| hexlock | Reverse | Hard | 500 | wondping0 |
| Matematika Menyenangkan Bukan | Reverse | Hard | 500 | hanzo |
| wraith | Reverse | Hard | 500 | ac3 |

---

## Dot Matrix

| Keterangan | Nilai |
| --- | --- |
| Kategori | Reverse |
| Difficulty | Hard |
| Poin | 500 |
| Author | - |
| Attachment | [dot-matrix.zip](/assets/files/gemastik-div-ii-2026/dot-matrix.zip) |

### Ringkasan

`printer_emu` adalah emulator x86-64 (statically linked, stripped) untuk VM 8-bit kustom. Program ini memuat `firmware.rom` (931 byte) lalu menggambar hasil *dot-matrix* ke `page.pbm`. Setelah membaca tabel opcode VM dan isi `firmware.rom`, terlihat cek `service_code` 8-byte yang rumusnya bisa dibalik (`dm8-2026`) untuk membuka *keystream* PRNG dan mencetak flag.

### Solusi

#### Langkah 1: Reverse VM & Pengecekan Firmware

Disassembly `main` (`0x4016c0`) dan dispatcher VM pada `printer_emu`:

```bash
objdump -d --start-address=0x4016c0 --stop-address=0x402230 printer_emu
```

<details markdown="1">
<summary>Potongan output objdump: loop fetch &amp; jump-table VM (0x4017a9..0x4017cb)</summary>

```text
  4017a9:	0f b7 c8             	movzwl %ax,%ecx
  4017ac:	8d 50 01             	lea    0x1(%rax),%edx
  4017af:	0f b6 b1 20 04 4b 00 	movzbl 0x4b0420(%rcx),%esi ; baca opcode dari RAM[PC]
  4017b6:	66 89 15 4b ec 0a 00 	mov    %dx,0xaec4b(%rip)   # 0x4b0408 (PC += 1)
  4017bd:	40 80 fe 61          	cmp    $0x61,%sil
  4017c1:	0f 87 a6 00 00 00    	ja     0x40186d
  4017c7:	40 0f b6 ce          	movzbl %sil,%ecx
  4017cb:	ff 24 cd 10 d1 47 00 	jmp    *0x47d110(,%rcx,8)  ; dispatch via jump table
```

</details>

Instruksi kuncinya ada di `0x4017af` (membaca 1 byte opcode dari `RAM[PC]`) dan `0x4017cb` (`jmp *0x47d110(,%rcx,8)`) yang langsung melompat ke handler tiap opcode. Hasilnya memperlihatkan VM berbasis *jump-table* (`0x47d110`) dengan 16 register 8-bit (`R0..R15` di `0x4b0410`), pointer 16-bit (`PTR` di `0x4b040c`), RAM 64 KB (`0x4b0420`), serta port I/O:
- Port `0x20` (`IN` opcode `0x60`): membaca byte dari argumen CLI `service_code`.
- Port `0x10` (`OUT` opcode `0x61`): menggambar 8 titik vertikal ke kanvas `320x64`, lalu dicetak ke stdout dan `page.pbm` saat `HALT` (`0x01`).

Opcode utama dari tabel `0x47d110` yang muncul di firmware:

| Opcode | Mnemonic | Fungsi |
| --- | --- | --- |
| `0x01` | `HALT` | Berhenti dan render kanvas ke stdout / `page.pbm` |
| `0x11` / `0x13` / `0x16` | `ADD` / `XOR` / `CMP rA, rB` | Operasi register ke register (update flag `Z`/`C`) |
| `0x20` / `0x23` | `MOVI` / `XORI rA, imm8` | Operasi register dengan immediate 8-bit |
| `0x40` / `0x42` | `LDPTR imm16` / `ADDPTR imm8` | Set atau geser pointer 16-bit `PTR` |
| `0x44` / `0x45` / `0x46` | `STR [PTR], rA` / `LDR+` / `STR+ rA, off` | Baca/tulis RAM pada `[PTR]` atau `[PTR + imm8]` |
| `0x52` / `0x55` / `0x56` / `0x57` | `JNZ` / `CALL` / `RET` / `DJNZ` | Percabangan, subrutin, dan loop decrement-jump |
| `0x60` / `0x61` | `IN rA, port` / `OUT rA, port` | Baca input `service_code` dan gambar ke kanvas |

Di `firmware.rom`:
1. `0x002f`: membaca 8 byte `service_code` ke alamat `0x8000..0x8007`.
2. `0x0041`: mengecek tiap byte dengan rumus `R2 = ((R2 + sc[i]) & 0xff) ^ 0x3f` (nilai awal `R2 = 0x5a`) lalu mencocokkannya dengan `rom[0x02a5..0x02ac]`.
3. `0x00f6` & `0x013e`: membuat seed 4-byte di `0x8010..0x8013` dari `sc[0..7]` lalu menjalankan **Xorshift32** pada 4 register 8-bit `R0..R3` (dimulai dengan 13x `SHL`/`RCL` pada `0x0155..0x01bb`) untuk meng-XOR `rom[0x02ad..0x03a2]` langsung ke output *dot-matrix*.

Potongan disassembly `firmware.rom` untuk pembacaan input (`0x002f`), validasi (`0x0041`, diulang 8 kali untuk indeks `0..7`), dan derivasi seed (`0x00f6`):

```text
; --- Baca 8 byte service_code ke 0x8000..0x8007 ---
002f: 40 00 80     LDPTR 0x8000
0032: 20 01 08     MOVI  R1, 0x08
0035: 60 00 20     IN    R0, 0x20
0038: 44 00        STR   R0
003a: 42 01        ADDPTR 0x01
003c: 57 01 35 00  DJNZ  R1, 0x0035
0040: 56           RET

; --- Validasi (diulang 8x untuk offset 0x00..0x07) ---
0041: 20 02 5a     MOVI  R2, 0x5a
0044: 40 00 80     LDPTR 0x8000
0047: 45 00 00     LDR+  R0, 0x00
004a: 11 20        ADD   R2, R0
004c: 23 02 3f     XORI  R2, 0x3f
004f: 40 a5 02     LDPTR 0x02a5
0052: 45 01 00     LDR+  R1, 0x00
0055: 16 21        CMP   R2, R1
0057: 52 f5 00     JNZ   0x00f5       ; -> HALT jika gagal
...
00f5: 01           HALT

; --- Derivasi seed PRNG 4-byte di 0x8010..0x8013 ---
00f6: 40 00 80     LDPTR 0x8000
00f9: 45 00 00     LDR+  R0, 0x00
00fc: 45 04 04     LDR+  R4, 0x04
00ff: 13 04        XOR   R0, R4
0101: 23 00 b9     XORI  R0, 0xb9     ; dst untuk R1..R3 dgn 0x79, 0x37, 0x9e
```

Alur eksekusi firmware di dalam VM:

```mermaid
flowchart LR
    A["CLI service_code (8 byte)"] -->|"IN port 0x20"| B["RAM 0x8000..0x8007"]
    B --> C["Validasi R2 = ((R2 + sc[i]) & 0xff) ^ 0x3f"]
    C -->|"Cocok rom[0x02a5..0x02ac]"| D["Seed PRNG 4-byte (0x8010..0x8013)"]
    C -->|"Tidak cocok"| E["HALT (0x00f5)"]
    D --> F["XOR rom[0x02ad..0x03a2]"]
    F -->|"OUT port 0x10"| G["Kanvas 320x64 & page.pbm"]
```

#### Langkah 2: Pulihkan `service_code` dan Jalankan `printer_emu`

Karena tiap langkah validasi hanya menjumlahkan `sc[i]` ke `R2` lalu meng-XOR hasilnya dengan `0x3f`, sementara nilai `R2` hasil setiap iterasi tersimpan utuh di `rom[0x02a5..0x02ac]`, kita tidak perlu melakukan brute-force. Membalikkan operasinya (`sc[i] = ((target[i] ^ 0x3f) - prev_R2) & 0xff`) langsung menghasilkan `service_code = dm8-2026`, yang bisa dijalankan dengan `./printer_emu firmware.rom dm8-2026` atau melalui skrip solver berikut:

```python
import subprocess

rom = open("firmware.rom", "rb").read()
target = rom[0x02a5:0x02ad]

r2 = 0x5a
sc = []
for b in target:
    sc.append(((b ^ 0x3f) - r2) & 0xff)
    r2 = b

service_code = bytes(sc).decode()
print("Recovered service_code:", service_code)
subprocess.run(["./printer_emu", "firmware.rom", service_code], check=True)
```

Output:

```text
Recovered service_code: dm8-2026
[printer] output 245x7 dots:

 ###  ##### #   #  ###   #### ##### ##### #   #   #    ###    ##  ##### #   # #####       ####  ####    #   #   # ##### ##### ####         #### ####  #####    #  #   #  ####       ####   ###  #####       #   #    #  ##### ####    #   #   #  ##  
#   # #     ## ## #   # #       #     #   #  #   ##   #   #  #      #   #   #    #        #   # #   #  ##   ##  #   #      #  #   #       #     #   #    #    ##  #  #  #           #   # #   #   #         ## ##   ##    #   #   #  ##   #   #    # 
#     #     # # # #   # #       #     #   # #     #   #   #  #      #   #   #   #         #   # #   #   #   # # #   #     #   #   #       #     #   #   #    # #  # #   #           #   # #  ##   #         # # #  # #    #   #   #   #    # #     # 
# ### ####  # # # #####  ###    #     #   ##      #    #### ##      #   #####    #        ####  ####    #   #  ##   #      #  ####         ###  ####     #  #  #  ##     ###        #   # # # #   #         # # # #  #    #   ####    #     #      ##
#   # #     #   # #   #     #   #     #   # #     #       #  #      #   #   #     #       #     # #     #   #   #   #       # # #             # #         # ##### # #       #       #   # ##  #   #         #   # #####   #   # #     #    # #     # 
#   # #     #   # #   #     #   #     #   #  #    #      #   #      #   #   # #   #       #     #  #    #   #   #   #   #   # #  #            # #     #   #    #  #  #      #       #   # #   #   #         #   #    #    #   #  #    #   #   #    # 
 ###  ##### #   # #   # ####    #   ##### #   #  ###   ##     ##    #   #   #  ###  ##### #     #   #  ###  #   #   #    ###  #   # ##### ####  #      ###     #  #   # ####  ##### ####   ###    #   ##### #   #    #    #   #   #  ###  #   #  ##  

[printer] halaman ditulis ke page.pbm
```

### Flag

```text
GEMASTIK19{TH3_PR1NT3R_SP34KS_D0T_M4TR1X}
```

---

## hexlock

| Keterangan | Nilai |
| --- | --- |
| Kategori | Reverse |
| Difficulty | Hard |
| Poin | 500 |
| Author | wondping0 |
| Attachment | [hexlock.zip](/assets/files/gemastik-div-ii-2026/hexlock.zip) |

### Ringkasan

`hexlock` adalah binary ELF 64-bit Go (statically linked, stripped) yang diobfuskasi dengan garble. Program mengenkripsi input flag memakai AES-128-GCM, lalu membandingkan hasilnya (66 byte) dengan ciphertext target di dalam binary. Kalau cek anti-debug `TracerPid:` dilewati di `gdb`, kita bisa mengambil kunci AES 16-byte langsung dari memori sebelum `aes.NewCipher` dipanggil, lalu mendekripsi ciphertext target untuk mendapat flag.

### Analisis Teknis

#### 1. Identifikasi Binary & Titik Masuk (`main.main` di `0x4ace40`)

Identifikasi awal binary, section `.gopclntab`, string target, dan disassembly fungsi kunci dilakukan dengan:

```bash
file hexlock
readelf -S hexlock | grep gopclntab
strings -t x hexlock | grep -E "Correct!|Wrong."
objdump -d --start-address=0x4acba0 --stop-address=0x4ad150 hexlock
```

<details markdown="1">
<summary>Potongan output objdump: anti-debug (0x4acc40) dan AES-GCM (0x4acd74)</summary>

```text
00000000004acc40 <.text+0xabc40>:
  4acc40:	e8 db f4 ff ff       	call   0x4ac120            ; Shard 5 (24-bit brute force)
  4acc45:	e8 b6 fa ff ff       	call   0x4ac700            ; cek TracerPid:
  4acc4a:	84 c0                	test   %al,%al
  4acc4c:	74 0c                	je     0x4acc5a
  4acc4e:	0f b6 44 24 25       	movzbl 0x25(%rsp),%eax
  4acc53:	83 f0 11             	xor    $0x11,%eax          ; buf[5] ^= 0x11 jika terdeteksi
  4acc56:	88 44 24 25          	mov    %al,0x25(%rsp)
  4acc5a:	e8 e1 fb ff ff       	call   0x4ac840            ; Shard 6 (ELF section hash)
  4acc5f:	0f 10 04 24          	movups (%rsp),%xmm0
  4acc63:	0f 11 44 24 30       	movups %xmm0,0x30(%rsp)
  4acc68:	e8 d3 04 00 00       	call   0x4ad140            ; CPUID

00000000004acd74 <.text+0xabd74>:
  4acd74:	48 89 d9             	mov    %rbx,%rcx
  4acd77:	e8 c4 49 fc ff       	call   0x471740            ; crypto/aes.NewCipher
  4acd7c:	0f 1f 40 00          	nopl   0x0(%rax)
  4acd80:	48 85 c9             	test   %rcx,%rcx
  4acd83:	75 7d                	jne    0x4ace02
  4acd85:	90                   	nop
  4acd86:	b9 0c 00 00 00       	mov    $0xc,%ecx           ; nonceSize = 12
  4acd8b:	bf 10 00 00 00       	mov    $0x10,%edi          ; tagSize = 16
  4acd90:	e8 4b 29 fc ff       	call   0x46f6e0            ; crypto/cipher.NewGCM
```

</details>

Bagian penting dari potongan ini ada di `0x4acc4a` (`test %al,%al`) yang menentukan apakah anti-debug merusak kunci lewat `0x4acc53` (`xor $0x11,%eax`), dan `0x4acd77` (`call 0x471740`) tempat kunci 16-byte final diserahkan ke `crypto/aes.NewCipher`.

- Section `.gopclntab` (`0xfbc60`, `nfunc=1915`, `textStart=0x401000`) berisi nama fungsi/simbol teracak (`ZWYq3rN.*`, `z3pG7C.JLHTCtOZU`, `z22ztYvOEtjQ.F1lW1a`, serta nama kosong pada fungsi `main`), ciri khas obfuskator Go garble.
- String `"Correct!"` (`0xd3755` / VA `0x4d3755`, box di `0x4f7c80`) dan `"Wrong."` (`0xd360d` / VA `0x4d360d`, box di `0x4f7c90`) direferensikan masing-masing pada `0x4ad0e3` dan `0x4ad074` di dalam fungsi `0x4ace40` (`main.main`).
- Alur `0x4ace40`:
  1. Membaca argumen CLI (`[0x573948] > 1`) atau membaca `stdin` dengan prompt `flag> `, lalu melakukan trim (`0x4acfea` -> `0x45ebc0`) dan konversi ke `[]byte`.
  2. Memanggil `0x4acba0` (`0x4ad015`) untuk membentuk kunci AES 16-byte.
  3. Memanggil `0x4acd40` (`0x4ad040`) untuk mengenkripsi input dengan AES-128-GCM.
  4. Memastikan panjang output sama dengan `[0x56f498]` (`66` byte), lalu membandingkannya byte per byte (`0x4ad0ae..0x4ad0c6`) dengan ciphertext target di `[0x56f490]` (`0x567660`).

#### 2. Enkripsi AES-128-GCM (`0x4acd40`)

- `0x4acd77`: memanggil `0x471740` (`crypto/aes.NewCipher`) dengan kunci `0x10` (16 byte).
- `0x4acd90`: memanggil `0x46f6e0` (`crypto/cipher.NewGCM`) dengan `nonceSize = 0xc` (12 byte) dan `tagSize = 0x10` (16 byte).
- `0x4acdea`: memanggil `aead.Seal(nil, nonce, plaintext, nil)` menggunakan:
  - Nonce (12 byte di `0x567148`): `194b00b0922d969e007055a4`
  - Additional Data (AAD): `nil` (`0x4acdd1..0x4acdde`)
  - Output: 50 byte ciphertext + 16 byte GCM tag = 66 byte.

#### 3. Derivasi Kunci 16-Byte / "6 Shards" (`0x4acba0`)

Fungsi `0x4acba0` menyusun buffer 16-byte (`buf[0..15]`) dari beberapa komponen:

1. Shard 1 (`buf[0..2]`, `0x4acbc2..0x4acbdb`): `data[0x567042 + i] ^ 0x5a` (`d432d1` -> `8e688b`).
2. Shard 2 (`buf[3..5]`, `0x4acbe2..0x4acc04`): `(data[0x567046 + i] * 7 + 0x3d) & 0xff` (`4c8560` -> `51e0dd`).
3. Shard 3 (`buf[9..11]`, `0x4acc06..0x4acc24`, `0x4accf6..0x4acd1f`): bit-packing LSB (`& 1`) dari 24 byte di `0x567290` menjadi 3 byte (`d35b35`).
4. Shard 4 (`buf[12..15]`, `0x4acc25..0x4acc32`): `uint32_le(0x56704c) ^ uint32_le(0x567050)` (`9553ac6c ^ a11f8bde`).
5. Shard 5 (`buf[6..8]`, `0x4ac120`, worker `0x4ac4a0`): brute-force paralel (goroutine `0..0x1000000`) hingga `sha256(buf[:16])[:8] == 5666e823b54cec14` (`0x567090`), menghasilkan `buf` lengkap `8e688b51e0dd68dcd35b357f344c27b2`.
6. Anti-Debug (`0x4ac700` di `0x4acc45`): membaca `/proc/self/status` (`0x4d4693`) untuk baris `TracerPid:` (`0x4d3a7f`). Jika nilainya bukan `"0"` (`0x4d3458`), instruksi `0x4acc4e` mengeksekusi `buf[5] ^= 0x11` untuk merusak kunci.
7. Shard 6 (Self-Integrity Hash ELF, `0x4ac840` di `0x4acc5a`): membuka `/proc/self/exe` (`0x4d4034`), memindai section ELF `SHT_PROGBITS` berflag `SHF_WRITE`, mengenolkan target ciphertext jika ada, lalu mengambil 16 byte pertama dari `sha256` (`0x4745c0`).
8. CPUID & Mixing (`0x4ad140` & `0x4acc8c..0x4acce4`): mengambil `cpuid(eax=1, ecx=0).edx & 0x07808011` (`0x4acc83`). Mask `0x07808011` hanya memilih bit EDX `[0, 4, 15, 23, 24, 25, 26]` (`FPU`, `TSC`, `CMOV`, `MMX`, `FXSR`, `SSE`, `SSE2`), yang semuanya merupakan fitur wajib arsitektur baseline x86-64 sehingga nilainya tetap sama di semua mesin x86-64. Tiap byte kunci lalu dihitung dengan:

   ```text
   key[i] = rol8(data_5671a0[i] ^ buf[i], 3) ^ elf_hash[i] ^ ((cpuid_masked >> ((i % 4) * 8)) & 0xff)
   ```

Alur derivasi kunci 16-byte sampai validasi AES-GCM:

```mermaid
flowchart TD
    S1["Shard 1..4 (XOR, affine, LSB, XOR32)"] --> BUF["buf[0..15]"]
    S5["Shard 5: brute-force 24-bit SHA-256"] --> BUF
    BUF --> DBG{"TracerPid != 0? (0x4ac700)"}
    DBG -->|"Ya"| CORR["buf[5] ^= 0x11 (kunci rusak)"]
    DBG -->|"Tidak (bypass $rax=0)"| MIX["Mixing: rol8(data ^ buf, 3) ^ elf_hash ^ cpuid"]
    CORR --> MIX
    S6["Shard 6: SHA-256 section ELF (0x4ac840)"] --> MIX
    CPU["CPUID EAX=1 EDX & 0x07808011"] --> MIX
    MIX -->|"key 16-byte (0x4acd77)"| GCM["AES-128-GCM Seal(nonce, input)"]
    GCM --> CMP["Bandingkan 66 byte dengan target 0x567660"]
```

<details markdown="1">
<summary>Decompiler IDA Pro: sub_4ACBA0</summary>

```c
__int128 sub_4ACBA0()
{
  __int64 v0; // r14
  __int128 v1; // xmm15
  __int64 i; // rax
  __int64 j; // rax
  __int64 k; // rax
  __int64 v5; // rcx
  char v6; // dl
  __int64 m; // rcx
  int v8; // ebx
  unsigned __int64 v9; // rbx
  __int128 v10; // [rsp+0h] [rbp-48h]
  __int128 v11; // [rsp+10h] [rbp-38h]
  __int128 v12; // [rsp+20h] [rbp-28h]
  __int128 v13; // [rsp+30h] [rbp-18h]
  _UNKNOWN *retaddr; // [rsp+48h] [rbp+0h] BYREF

  if ( (unsigned __int64)&retaddr <= *(_QWORD *)(v0 + 16) )
    sub_4546C0();
  v12 = v1;
  for ( i = 0LL; i < 3; ++i )
    *((_BYTE *)&v12 + i) = byte_567042[i] ^ 0x5A;
  for ( j = 0LL; j < 3; ++j )
    *((_BYTE *)&v12 + j + 3) = 7 * byte_567046[j] + 61;
  for ( k = 0LL; k < 3; ++k )
  {
    v5 = 0LL;
    v6 = 0;
    while ( v5 < 8 )
    {
      v9 = v5 + 8 * k;
      if ( v9 >= 0x18 )
        sub_4567E0();
      v8 = (aSuUefulLetsibr[v9] & 1) << v5++;
      v6 |= v8;
    }
    *((_BYTE *)&v12 + k + 9) = v6;
  }
  HIDWORD(v12) = dword_567050 ^ dword_56704C;
  sub_4AC120();
  if ( (unsigned __int8)sub_4AC700() )
    BYTE5(v12) ^= 0x11u;
  sub_4AC840();
  v13 = v10;
  sub_4AD140();
  v11 = 0LL;
  for ( m = 0LL; m < 16; ++m )
    *((_BYTE *)&v11 + m) = __ROL1__(*((_BYTE *)&v12 + m) ^ byte_5671A0[m], 3) ^ *((_BYTE *)&v13 + m) ^ (8 * (m - (m & 0xFFFFFFFFFFFFFFFCLL)) < 0x20 ? ((unsigned int)v10 & 0x7808011) >> (8 * (m - (m & 0xFC))) : 0);
  return v11;
}
```

</details>

### Solusi & Skrip Solver

Fungsi `0x4acba0` menggabungkan 6 komponen, termasuk brute-force 24-bit (`0x4ac120`) dan hash section ELF (`0x4ac840`) yang memilih `SectionHeader` tertentu lalu mengenolkan byte ciphertext. Daripada menulis ulang parsing ELF hasil obfuskasi `garble` yang rawan salah offset, jauh lebih mudah mengambil kunci 16-byte langsung saat `aes.NewCipher` (`0x4acd77`) dipanggil.

Supaya kunci tidak dirusak oleh cek `TracerPid:` di `0x4ac700` (yang menjalankan `0x4acc4e`: `buf[5] ^= 0x11` saat ada debugger), kita pasang breakpoint di `0x4acc4a` (`test al, al`) lalu paksa `$rax = 0` di `gdb`. Sinyal `SIGURG` juga perlu diabaikan dengan `handle SIGURG nostop noprint pass` agar `gdb` tidak terus berhenti karena sinyal internal goroutine Go saat brute-force berjalan.

Karena `key` dan `nonce` AES-128-GCM tidak bergantung pada input user, input hanya dienkripsi lalu dicocokkan dengan ciphertext target (`0x567660`). Pada Go register ABI, `crypto/aes.NewCipher(key []byte)` menerima header slice sebagai `(ptr=RAX, len=RBX, cap=RCX)`, sehingga membaca 16 byte di `$rax` tepat pada `0x4acd77` (`7f8a7205095edb11515d302c2695808a`) langsung memberi kunci AES final untuk mendekripsi ciphertext target sekaligus memverifikasi 16-byte GCM tag.

Skrip solver berikut mengotomasi langkah `gdb` tersebut dan mendekripsi flag:

```python
import re, struct, subprocess
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

gdb_out = subprocess.check_output([
    "gdb", "-q", "-batch",
    "-ex", "handle SIGURG nostop noprint pass",
    "-ex", "b *0x4acc4a",
    "-ex", "b *0x4acd77",
    "-ex", "r GEMASTIK19{test}",
    "-ex", "set $rax = 0",
    "-ex", "c",
    "-ex", "x/16bx $rax",
    "./hexlock"
], text=True)

key = bytes(int(x, 16) for x in re.findall(r"\t0x([0-9a-f]{2})", gdb_out.split("hit Breakpoint 2")[1]))

with open("hexlock", "rb") as f:
    data = f.read()

nonce = data[0x167040 + (0x567148 - 0x567040) : 0x167040 + (0x567148 - 0x567040) + 12]
ct_ptr, ct_len = struct.unpack_from("<QQ", data, 0x16efc0 + (0x56f490 - 0x56efc0))
ct_off = 0x167040 + (ct_ptr - 0x567040)
ct = data[ct_off : ct_off + ct_len]

print(AESGCM(key).decrypt(nonce, ct, None).decode())
```

Verifikasi:

```bash
./hexlock 'GEMASTIK19{6_sh4rd5_r34ss3mbl3_th3_g0ph3r5_s3cr3t}'
# Correct!
```

### Flag

```text
GEMASTIK19{6_sh4rd5_r34ss3mbl3_th3_g0ph3r5_s3cr3t}
```

---

## Matematika Menyenangkan Bukan

| Keterangan | Nilai |
| --- | --- |
| Kategori | Reverse |
| Difficulty | Hard |
| Poin | 500 |
| Author | hanzo |
| Attachment | [matematika-menyenangkan-bukan.zip](/assets/files/gemastik-div-ii-2026/matematika-menyenangkan-bukan.zip) |

### Ringkasan

`MatematikaMenyenangkanBukan.exe` adalah aplikasi desktop Rust + Tauri v2.11.5 (`id.gemastik.mmb`, crate `mmb`). Untuk mendapat flag (`certificate`), pemain harus menamatkan 1.000.000 level berurutan karena kunci dekripsi flag berasal dari rantai hash SHA-256 sepanjang 1.000.000 iterasi. Karena semua perpindahan state selalu tetap dan tidak memakai input rahasia dari luar, rantai hash ini bisa kita hitung langsung di Python dalam waktu kurang dari satu detik.

### Analisis Binary

#### 1. Identifikasi Awal

Pengecekan tipe binary dan string framework dilakukan dengan:

```bash
file MatematikaMenyenangkanBukan.exe
strings -a MatematikaMenyenangkanBukan.exe | grep -oE "std::sync::poison::mutex::Mutex<mmb::Game>|ViewleveltargettilestakenTapResultokresetviewcertificate|tauri_version"
```

<details markdown="1">
<summary>Output identifikasi binary</summary>

```text
MatematikaMenyenangkanBukan.exe: PE32+ executable for MS Windows 6.00 (GUI), x86-64, 6 sections
std::sync::poison::mutex::Mutex<mmb::Game>
ViewleveltargettilestakenTapResultokresetviewcertificate
tauri_version
```

</details>

- Tipe file: `PE32+ executable for MS Windows 6.00 (GUI), x86-64`.
- String binary menunjukkan penggunaan framework Tauri 2.11.5 dengan state `std::sync::poison::mutex::Mutex<mmb::Game>` serta field JSON `View`, `level`, `target`, `tiles`, `taken`, `TapResult`, `ok`, `reset`, `view`, dan `certificate`.

#### 2. Inisialisasi State (`0x1400e3f41`)

Saat game diinisialisasi atau di-reset, fungsi di `0x1400e3f41` melakukan:
- Mengisi `Game.state` (32 byte) dengan hasil `SHA256` dari seed 32-byte yang tersimpan di `.rdata` pada alamat `0x14024749c`.
- Mengatur `Game.level = 0` dan mengosongkan `Game.taken`.

#### 3. Mekanisme Tiap Level (`0x14013a919`, `0x14013a96f`, `0x1400d3789..0x1400d38c9`)

Pada setiap level, target urutan 5 tile (`0..4`) diturunkan langsung dari `Game.state`:
1. `0x14013a919` (Fisher-Yates Shuffle):
   Menginisialisasi array `p = [0, 1, 2, 3, 4]`, lalu mengacak dari indeks `i = 4` turun ke `1`:
   - `j = state[i] % (i + 1)`
   - Tukar `p[i]` dengan `p[j]`.
2. `0x14013a96f` (Invers Permutasi):
   Menghitung invers permutasi `inv[p[k]] = k` untuk `k = 0..4`. Nilai `inv` inilah yang menjadi 5-byte urutan input (`tiles`) yang harus ditekan pemain.
3. Update State (`0x1400d3800..0x1400d38c9`):
   Setelah 5 tile ditekan dengan benar, state diperbarui dengan `SHA256` (fungsi `0x14013a546`):

   ```text
   state = SHA256(state || inv || level_u32_le)
   level += 1
   ```

   Proses ini berlanjut hingga `level == 0xf4240` (1.000.000).

<details markdown="1">
<summary>Decompiler IDA Pro: loop update state (0x1400d3789..0x1400d38c9)</summary>

```c
v3 = *(_QWORD *)&v78[8] + 32LL;
v21 = sub_14013A96F(*(_QWORD *)&v78[8] + 32LL);
*(_DWORD *)v78 = v21;
v78[4] = BYTE4(v21);
v22 = *(_QWORD *)(v19 + 24);
if ( v22 >= 5 )
  sub_1401D9ADF(*(_QWORD *)(v19 + 24), 5LL, &off_1401F9240);
if ( v10 != (unsigned __int8)v78[v22] )
{
  sub_1400E3F41(v78);
  sub_1401B4AA4(*(_QWORD *)(v19 + 8), *(_QWORD *)(v19 + 16));
  v34 = *(_OWORD *)v78;
  v35 = *(_OWORD *)&v78[16];
  v36 = *(_OWORD *)&v78[32];
  v20[3] = *(_OWORD *)&v78[48];
  v20[2] = v36;
  v20[1] = v35;
  *v20 = v34;
  sub_1400E3F7A(v81, v20);
  *(_WORD *)&v81[80] = 256;
  goto LABEL_33;
}
if ( v22 == *(_QWORD *)v20 )
  sub_1401B84D7(v20);
*(_QWORD *)(*(_QWORD *)(v19 + 16) + 8 * v22) = v10;
*(_QWORD *)(v19 + 24) = v22 + 1;
if ( v22 != 4 )
{
  sub_1400E3F7A(v81, v20);
  *(_WORD *)&v81[80] = 1;
  goto LABEL_33;
}
v80 = v20;
v69 = (char)v7;
v23 = v19 + 64;
v24 = *(_DWORD *)(v19 + 64);
v25 = sub_14013A96F(v19 + 32);
LODWORD(v71) = v25;
BYTE4(v71) = BYTE4(v25);
*(_QWORD *)v81 = sub_14013A8D5(41LL);
*(_OWORD *)&v81[8] = v26;
sub_14013A4FD(v81, v19 + 32, v19 + 64);
sub_14013A4FD(v81, &v71, (char *)&v71 + 5);
*(_DWORD *)v78 = v24;
sub_14013A4FD(v81, v78, &v78[4]);
v7 = *(_BYTE **)&v81[8];
v77 = v19;
sub_14013A546(v78, *(_QWORD *)&v81[8], *(_QWORD *)&v81[16]);
sub_14013A84D(*(_QWORD *)v81, v7);
v27 = *(_OWORD *)v78;
v19 = v77;
*(_OWORD *)(v3 + 16) = *(_OWORD *)&v78[16];
*(_OWORD *)v3 = v27;
*(_DWORD *)(v19 + 64) = ++v24;
*(_QWORD *)(v19 + 24) = 0LL;
if ( v24 != 1000000 )
```

</details>

#### 4. Derivasi Kunci & Dekripsi Flag (`0x1400d38cf..0x1400d3e28`)

Ketika `level == 1_000_000`:
1. Menghitung `key_base = SHA256(state || b"SQNC")` (4 byte `b"SQNC"` berada di `0x140247498`).
2. Membangun keystream dengan menggabungkan `SHA256(key_base || i_u32_le)` untuk `i = 0, 1, ...` hingga panjang buffer melebihi `0x32` (50 byte), sehingga menghasilkan 64 byte (`i = 0` dan `i = 1`).
3. Melakukan XOR antara 51 byte pertama keystream dengan 51 byte (`0x33`) data terenkripsi di `0x1401f9258`.
4. Memvalidasi hasil dekripsi (`dec`):
   - 4 byte pertama (`dec[0:4]`) harus bernilai `0x434e5153` (little-endian dari `b"SQNC"`).
   - 4 byte berikutnya (`dec[4:8]`) adalah checksum CRC-32 (polinomial `0xedb88320`) dari `dec[8:]`.
   - Jika valid, `dec[8:]` (43 byte) di-decode sebagai UTF-8 dan dikembalikan sebagai `certificate` (flag).

### Solusi

Karena `Game.state` awal berasal dari konstanta `.rdata` (`0x14024749c`) dan semua level `0..999.999` hanya bergantung pada `state`, `inv`, dan nomor `level` (tanpa angka acak atau input rahasia dari luar), kita tidak perlu mengklik UI Tauri. Cukup ambil `init_seed` dan `enc_flag` dari file PE, lalu jalankan 1.000.000 iterasi SHA-256 di Python:

<details markdown="1">
<summary>solve_mmb.py</summary>

{% raw %}
```python
import hashlib
import struct
import zlib
import pefile

BIN_PATH = "MatematikaMenyenangkanBukan.exe"

pe = pefile.PE(BIN_PATH)
with open(BIN_PATH, "rb") as f:
    data = f.read()

def va_to_off(va: int) -> int:
    return pe.get_offset_from_rva(va - pe.OPTIONAL_HEADER.ImageBase)

init_seed = data[va_to_off(0x14024749c):va_to_off(0x14024749c) + 32]
enc_flag = data[va_to_off(0x1401f9258):va_to_off(0x1401f9258) + 0x33]

# Inisialisasi state level 0 (0x1400e3f41)
state = hashlib.sha256(init_seed).digest()

# Simulasi 1.000.000 level
for level in range(1_000_000):
    p = [0, 1, 2, 3, 4]
    for rdx in range(5, 1, -1):
        j = state[rdx - 1] % rdx
        p[rdx - 1], p[j] = p[j], p[rdx - 1]
    inv = [0] * 5
    for i in range(5):
        inv[p[i]] = i
    state = hashlib.sha256(state + bytes(inv) + struct.pack("<I", level)).digest()

# Derivasi keystream dan dekripsi (0x1400d38cf - 0x1400d3e28)
key_base = hashlib.sha256(state + b"SQNC").digest()
stream = b""
i = 0
while len(stream) <= 0x32:
    stream += hashlib.sha256(key_base + struct.pack("<I", i)).digest()
    i += 1

dec = bytes(stream[j] ^ enc_flag[j] for j in range(0x33))
assert dec[:4] == b"SQNC"
assert struct.unpack("<I", dec[4:8])[0] == (zlib.crc32(dec[8:]) & 0xFFFFFFFF)

print(dec[8:].decode())
```
{% endraw %}

</details>

Jalankan solver:

```bash
python3 solve_mmb.py
```

Output eksekusi:

```text
GEMASTIK19{m4th_15_fun_unt1l_l3v3l_1000000}
```

### Flag

```text
GEMASTIK19{m4th_15_fun_unt1l_l3v3l_1000000}
```

---

## wraith

| Keterangan | Nilai |
| --- | --- |
| Kategori | Reverse |
| Difficulty | Hard |
| Poin | 500 |
| Author | ac3 |
| Attachment | [wraith.zip](/assets/files/gemastik-div-ii-2026/wraith.zip) |

### Ringkasan

`wraith` adalah binary ELF x86-64 (statically linked, stripped) yang mengecek flag memakai VM kustom berisi 320 instruksi 3-byte. Bytecode VM ini dienkripsi dengan stream cipher berbasis SplitMix64. Karena setiap operasi di dalam VM bisa dibalik satu per satu, kita cukup mendekripsi bytecode-nya lalu menjalankan semua instruksi secara mundur dari nilai target.

### Solusi

#### Langkah 1: Analisis Alur `main` (`0x4017a0`)

Inspeksi awal tipe binary dan disassembly fungsi `main`:

```bash
file wraith
objdump -d --start-address=0x4017a0 --stop-address=0x401c20 wraith
```

<details markdown="1">
<summary>Potongan output objdump: dekripsi SplitMix64 (0x4018eb) dan dispatcher VM (0x4019aa)</summary>

```text
00000000004018eb <.text+0x76b>:
  4018eb:	49 bc 15 7c 4a 7f b9 	movabs $0x9e3779b97f4a7c15,%r12
  4018f2:	79 37 9e 
  4018f5:	48 bd b9 e5 e4 1c 6d 	movabs $0xbf58476d1ce4e5b9,%rbp
  4018fc:	47 58 bf 
  4018ff:	48 bb eb 11 31 13 bb 	movabs $0x94d049bb133111eb,%rbx
  401906:	49 d0 94 
  ...
  401920:	4d 01 e2             	add    %r12,%r10           ; mixer SplitMix64
  401923:	31 c9                	xor    %ecx,%ecx
  401925:	4c 89 d2             	mov    %r10,%rdx
  401928:	48 c1 ea 1e          	shr    $0x1e,%rdx
  40192c:	4c 31 d2             	xor    %r10,%rdx
  40192f:	48 0f af d5          	imul   %rbp,%rdx
  401933:	48 89 d0             	mov    %rdx,%rax
  401936:	48 c1 e8 1b          	shr    $0x1b,%rax
  40193a:	48 31 d0             	xor    %rdx,%rax
  40193d:	48 0f af c3          	imul   %rbx,%rax
  401941:	48 89 c2             	mov    %rax,%rdx
  401944:	48 31 f0             	xor    %rsi,%rax
  401947:	48 c1 c6 1d          	rol    $0x1d,%rsi
  40194b:	48 c1 ea 1f          	shr    $0x1f,%rdx
  40194f:	48 31 d0             	xor    %rdx,%rax
  401952:	4c 01 c0             	add    %r8,%rax
  401955:	48 31 c6             	xor    %rax,%rsi
  401958:	48 c1 c0 11          	rol    $0x11,%rax
  40195c:	49 89 c0             	mov    %rax,%r8

00000000004019aa <.text+0x82a>:
  4019aa:	48 8d 7c 24 40       	lea    0x40(%rsp),%rdi
  4019af:	b9 10 00 00 00       	mov    $0x10,%ecx
  4019b4:	31 c0                	xor    %eax,%eax
  4019b6:	45 31 c0             	xor    %r8d,%r8d           ; error accumulator = 0
  4019b9:	f3 ab                	rep stos %eax,(%rdi)       ; reg[0..7] = 0
  4019bb:	be 03 00 00 00       	mov    $0x3,%esi
  4019c0:	eb 61                	jmp    0x401a23
  ...
  4019f4:	48 89 d0             	mov    %rdx,%rax           ; opcode 0x22: (x^y) + 2*(x&y)
  4019f7:	48 31 fa             	xor    %rdi,%rdx
  4019fa:	48 21 f8             	and    %rdi,%rax
  4019fd:	48 01 c0             	add    %rax,%rax
  401a00:	48 01 d0             	add    %rdx,%rax
  ...
  401a10:	83 c6 03             	add    $0x3,%esi           ; step 3 byte per instruksi
  401a17:	81 fe c6 03 00 00    	cmp    $0x3c6,%esi         ; 320 instruksi
  401a23:	41 0f b6 03          	movzbl (%r11),%eax         ; baca opcode
  401a27:	3c 55                	cmp    $0x55,%al
  401a2f:	76 91                	jbe    0x4019c2            ; 0x11, 0x22, 0x33
  401a31:	3c 77                	cmp    $0x77,%al
  401a39:	3c 99                	cmp    $0x99,%al
  401a41:	3c 66                	cmp    $0x66,%al
```

</details>

Dari potongan tersebut:
- `0x4018eb..0x40195c`: konstanta `0x9e3779b97f4a7c15`, `0xbf58476d1ce4e5b9`, dan `0x94d049bb133111eb` menandai mixer SplitMix64 yang menghasilkan keystream 8-byte untuk mendekripsi bytecode VM.
- `0x4019f4..0x401a00`: handler opcode `0x22` menghitung `(x ^ y) + 2*(x & y)`, yang secara matematis identik dengan penjumlahan biasa `(x + y) mod 2^64`.
- `0x401a10..0x401a41`: loop melangkah 3 byte per instruksi hingga `esi == 0x3c6` (320 instruksi) sambil mendispatch opcode `0x11..0x99`.

Dari disassembly `main` (`0x4017a0..0x401c18`), alur program berjalan sebagai berikut:

1. Validasi Format Input (`0x4017a6..0x401831`)
   - Membaca input dari `stdin` dengan `fgets`, menghapus newline (`strcspn`), lalu memastikan panjang string tepat `0x2c` (44 karakter).
   - Memeriksa awalan `"GEMASTIK19{"` (`strncmp` 11 byte) dan karakter terakhir `'}'` pada indeks `0x2b`.
   - 32 byte isi flag (`buf[11..42]`) disalin dan dikemas menjadi 4 buah `uint64` little-endian (`inp[0..3]`) di `[rsp+0x20 .. rsp+0x38]`.

2. Dekripsi Bytecode VM (`0x401889..0x4019a4`)
   - Program menyalin 961 byte bytecode terenkripsi dari `.rodata` (`0x4892c0`, file offset `0x892c0`) ke stack (`[rsp+0x100]`).
   - Dua state awal `uint64` (`r8` dan `rsi`) diambil dari `0x4892b0` (`0x892b0..0x892bf`).
   - Setiap blok 8 byte didekripsi dengan XOR terhadap keystream `r14 = (rsi + r8) mod 2^64` yang dihasilkan oleh mixer SplitMix64 (`0x9e3779b97f4a7c15`, `0xbf58476d1ce4e5b9`, `0x94d049bb133111eb`) ditambah rotasi/XOR state `r8` dan `rsi`, hingga seluruh `0x1e08` bit (961 byte) selesai diproses.

3. Arsitektur VM (`0x4019aa..0x401c01`)
   - VM memiliki 8 register 64-bit `reg[0..7]` (diinisialisasi `0`), accumulator error `r8 = 0`, dan mengeksekusi instruksi 3-byte `(op, a1, a2)` sebanyak 320 kali (`esi` dari `3` hingga `0x3c6` dengan step `3`), lalu berhenti di opcode `0x88`:
     - `0x11`: `reg[a1] = inp[a2]` (load input)
     - `0x22`: `reg[a1] = (reg[a1] + reg[a2]) mod 2^64` (diimplementasikan sebagai `(x ^ y) + 2*(x & y)`)
     - `0x33`: `reg[a1] ^= reg[a2]`
     - `0x44`: `reg[a1] = rol64(reg[a1], a2 & 0x3f)`
     - `0x55`: `reg[a1] = reg[a2]` (muncul berulang dalam blok 4 instruksi `MOV r4,r1; MOV r1,r2; MOV r2,r3; MOV r3,r4`, yaitu rotasi siklik `(r1, r2, r3) <- (r2, r3, r1)`)
     - `0x66`: `reg[a1] = (reg[a1] + splitmix_const(a2)) mod 2^64`
     - `0x77`: `r8 |= (reg[a1] ^ target[a2])`, membandingkan dengan 4 `uint64` target di `0x489288` (`0x89288..0x892a7`)
     - `0x88`: halt; mencetak `"Correct!"` jika `r8 == 0`, atau `"Wrong."` jika tidak
     - `0x99`: `reg[a1] = (reg[a1] * mults[a2]) mod 2^64`, menggunakan tabel pengali ganjil di `0x4891c0` (`0x891c0`)

#### Langkah 2: Pemulihan Flag dengan Inversi VM

Alur validasi VM dan arah pemulihan flag-nya:

```mermaid
flowchart LR
    IN["Input 44 byte -> 4x uint64"] --> VM["Eksekusi 320 instruksi VM"]
    ENC["Bytecode 961 byte (.rodata)"] -->|"Dekripsi SplitMix64"| VM
    VM -->|"Opcode 0x77"| TGT["Target 4x uint64 (0x489288)"]
    TGT -.->|"Inversi mundur 320 instruksi"| IN
```

Dari hasil dekripsi 961 byte bytecode VM, tata letak instruksinya memastikan seluruh transformasi dapat dibalik langsung tanpa permutasi indeks:
- `insns[0..3]` adalah `(0x11, k, k)` untuk `k = 0..3` (`reg[k] = inp[k]`), `insns[316..319]` adalah `(0x77, k, k)` (`r8 |= reg[k] ^ target[k]`), dan byte ke-960 adalah `0x88` (`HALT`).
- Operasi penjumlahan, XOR, rotasi bit, dan perkalian dengan bilangan ganjil modulo `2^64` masing-masing memiliki invers tunggal.
- Opcode `0x55` (`MOV`) secara individual menimpa register, tetapi di bytecode hanya muncul dalam blok 4 instruksi `[(0x55, 4, 1), (0x55, 1, 2), (0x55, 2, 3), (0x55, 3, 4)]` menggunakan `r4` sebagai scratch, yaitu rotasi siklik `(r1, r2, r3) <- (r2, r3, r1)` yang inversnya `(r1, r2, r3) <- (r3, r1, r2)`.

Karena itu kita tidak butuh SMT solver seperti Z3; cukup mulai dari `reg[0..3] = target[0..3]` lalu jalankan 320 instruksi dari belakang ke depan (dengan `assert` pada pola `0x55` untuk memastikan asumsi tidak dilanggar).

<details markdown="1">
<summary>solve_wraith.py</summary>

{% raw %}
```python
import struct

M64 = (1 << 64) - 1


def rol64(x: int, n: int) -> int:
    n &= 63
    return ((x << n) | (x >> (64 - n))) & M64


def ror64(x: int, n: int) -> int:
    n &= 63
    return ((x >> n) | (x << (64 - n))) & M64


def splitmix_const(a: int) -> int:
    x = (a * 0x9E3779B97F4A7C15 + 0x3C6EF372FE94F82A) & M64
    x = ((x ^ (x >> 30)) * 0xBF58476D1CE4E5B9) & M64
    x = ((x ^ (x >> 27)) * 0x94D049BB133111EB) & M64
    return (x ^ (x >> 31)) & M64


with open("wraith", "rb") as f:
    data = f.read()

# 1. Dekripsi bytecode VM (961 byte di 0x892c0, state awal di 0x892b0)
vm_code = bytearray(data[0x892C0 : 0x892C0 + 961])
r8, rsi = struct.unpack("<2Q", data[0x892B0 : 0x892B0 + 16])

r10 = 0
off = 0
r9d = 0x1E08
while True:
    r10 = (r10 + 0x9E3779B97F4A7C15) & M64
    rdx = ((r10 ^ (r10 >> 30)) * 0xBF58476D1CE4E5B9) & M64
    rax = ((rdx ^ (rdx >> 27)) * 0x94D049BB133111EB) & M64
    rax = rax ^ rsi ^ (rax >> 31)
    rsi = rol64(rsi, 29)
    rax = (rax + r8) & M64
    rsi ^= rax
    r8 = rol64(rax, 17)
    r14 = (rsi + r8) & M64
    for c in range(0, 64, 8):
        if c == r9d:
            break
        vm_code[off] ^= (r14 >> c) & 0xFF
        off += 1
    else:
        r9d -= 64
        continue
    break

# 2. Balik eksekusi VM dari nilai target di 0x89288
mults = struct.unpack("<24Q", data[0x891C0 : 0x891C0 + 24 * 8])
targets = struct.unpack("<4Q", data[0x89288 : 0x89288 + 32])

reg = list(targets) + [0] * 4
insns = [(vm_code[i], vm_code[i + 1], vm_code[i + 2]) for i in range(0, 960, 3)]

i = len(insns) - 1
while i >= 0:
    op, a1, a2 = insns[i]
    if op == 0x55:
        assert insns[i - 3 : i + 1] == [(0x55, 4, 1), (0x55, 1, 2), (0x55, 2, 3), (0x55, 3, 4)]
        reg[1], reg[2], reg[3] = reg[3], reg[1], reg[2]
        i -= 4
        continue
    elif op == 0x22:
        reg[a1] = (reg[a1] - reg[a2]) & M64
    elif op == 0x33:
        reg[a1] ^= reg[a2]
    elif op == 0x44:
        reg[a1] = ror64(reg[a1], a2)
    elif op == 0x66:
        reg[a1] = (reg[a1] - splitmix_const(a2)) & M64
    elif op == 0x99:
        reg[a1] = (reg[a1] * pow(mults[a2], -1, 1 << 64)) & M64
    i -= 1

inner = b"".join(struct.pack("<Q", reg[k]) for k in range(4))
print((b"GEMASTIK19{" + inner + b"}").decode())
```
{% endraw %}

</details>

#### Langkah 3: Verifikasi

```bash
chmod +x wraith
printf 'GEMASTIK19{n3st3d_vm_MUL0_ant1z3_1nv_h4nd!!}\n' | ./wraith
# Output: Correct!
```

### Flag

```text
GEMASTIK19{n3st3d_vm_MUL0_ant1z3_1nv_h4nd!!}
```

---

## Penutup & Perbandingan

| Challenge | Platform / Bahasa | Proteksi Utama | Strategi Penyelesaian |
| --- | --- | --- | --- |
| Dot Matrix | Linux x86-64 / C (custom VM 8-bit) | Bytecode VM kustom + output PBM | Petakan jump-table opcode, lalu balikkan rumus cek `service_code` |
| hexlock | Linux x86-64 / Go (garble) | Obfuskasi simbol, 6-shard key, `TracerPid:`, `SIGURG` | Debugging di `gdb`, lewati `TracerPid`, ambil kunci final AES-128-GCM |
| Matematika Menyenangkan Bukan | Windows x86-64 / Rust + Tauri | 1.000.000 iterasi rantai SHA-256 di aplikasi GUI | Baca fungsi update state secara statis, lalu simulasikan di Python |
| wraith | Linux x86-64 / C (custom VM 64-bit) | Bytecode terenkripsi SplitMix64 + 320 instruksi VM | Dekripsi bytecode secara statis, lalu jalankan mundur dari nilai target |

Dua dari empat soal (Dot Matrix dan wraith) memakai VM kustom yang semua operasinya bisa dibalik tanpa butuh SMT solver. Di hexlock, cara dinamis lewat `gdb` jauh lebih cepat daripada menulis ulang parsing ELF hasil obfuskasi garble, sementara di Matematika Menyenangkan Bukan kuncinya ada pada memisahkan logika state Rust dari lapisan GUI Tauri.

---

## Referensi

### Dot Matrix

- Netpbm Portable Bitmap (`.pbm` format specification): <https://netpbm.sourceforge.net/doc/pbm.html>
- GNU Binutils `objdump`: `man 1 objdump`

### hexlock

- Garble (Go obfuscator): <https://github.com/burrowers/garble>
- Go Register ABI & `.gopclntab`: <https://go.dev/doc/asm> dan <https://pkg.go.dev/debug/gosym>
- Debugging Go dengan GDB (`SIGURG` async preemption): <https://go.dev/doc/gdb>
- Linux `TracerPid` (`/proc/self/status`): `man 5 proc_pid_status`
- AES-GCM (NIST SP 800-38D): <https://csrc.nist.gov/publications/detail/sp/800-38d/final>
- x86-64 `CPUID` (`EAX=1, EDX`): Intel 64 and IA-32 Architectures Software Developer's Manual, Vol. 2A

### Matematika Menyenangkan Bukan

- Tauri Architecture & IPC: [Tauri v2 Documentation: Calling Rust from the Frontend](https://v2.tauri.app/develop/calling-rust/)
- Fisher-Yates Shuffle: [Wikipedia: Fisher-Yates shuffle](https://en.wikipedia.org/wiki/Fisher%E2%80%93Yates_shuffle)
- SHA-256 Standard: [NIST FIPS 180-4: Secure Hash Standard (SHS)](https://csrc.nist.gov/publications/detail/fips/180-4/final)
- CRC-32 (IEEE 802.3, polinomial `0xedb88320`): [Python `zlib.crc32` Documentation](https://docs.python.org/3/library/zlib.html#zlib.crc32)
- Tools: `pefile`, `capstone`, `objdump`, `strings`, Python 3 (`hashlib`, `struct`, `zlib`).
