---
layout: post
title: "Hack The Box - Raining Primes"
description: "Crypto writeup for the Hack The Box Raining Primes challenge, covering AGCD with an SDA lattice, homomorphic key reset, polynomial RSA factorization, and AES-ECB decryption."
date: 2026-12-13
categories:
  - writeup
  - ctf
tags:
  - crypto
  - hackthebox
  - agcd
  - lll
  - lattice
  - rsa
  - aes
  - homomorphic-encryption
image: /assets/img/raining-primes/raining-primes-thumbnail.svg
author: rafidghanim
toc: true
featured: true
---

# HackTheBox - Raining Primes (Crypto)

## Challenge Overview

| Field | Detail |
|---|---|
| **Platform** | HackTheBox |
| **Challenge** | Raining Primes |
| **Category** | Cryptography |
| **Source** | `server.py` |
| **Solver** | `solve2.py` |
| **Flag** | `HTB{redacted}` |

The server generates a secret 640-bit prime `r`, derives an RSA modulus `n = p * q` and a random 256-bit AES key, and gives an interactive menu:

1. Generate prime: prints a fresh 1024-bit prime of the form `p = a * r + b`.
2. Update key: takes a list `k1` of 256 integers and updates the AES key bit by bit using a noisy homomorphic scheme.
3. Encrypt flag: pads and encrypts the flag with AES-256-ECB, then encrypts that ciphertext with RSA (`e = 65537`).
4. Exit: closes the connection.

Every generated prime, including `p` and `q` in the RSA modulus, shares the hidden factor `r`. Once we recover `r`, both the AES key update and the RSA modulus break.

---

## Source Code Analysis

In `server.py`, the bit-length constants are:

```python
A, B, P, R = 384, 256, 1024, 640
```

### Prime Generation (`gen_prime`)

```python
def gen_prime(self) -> int:
    while True:
        if (p := a() * self.r + b()).bit_length() == P and isPrime(p):
            return p
```

- `r` is a fixed 640-bit prime.
- `a()` returns a random 384-bit integer; `b()` returns a random 256-bit integer.
- Both the oracle (`option == 1`) and the RSA primes `p, q` come from `gen_prime()`.

### Key Update (`update_key`)

```python
def _public_key(self, private_key: list[int]) -> list[int]:
    m = [2 * b() + int(b_i) for b_i in private_key]
    return [a() * self.r + m_i for m_i in m]

def update_key(self, k1: list[int]):
    k0 = self._public_key(b2v(self.key))
    assert isinstance(k1, list) and all(isinstance(k1_i, int) for k1_i in k1)
    assert len(k0) == len(k1)
    assert all(self.r < k1_i <= 2 ** A * self.r for k1_i in k1)
    k = [k0_i * k1_i for k0_i, k1_i in zip(k0, k1)]
    bits = [(k_i % self.r) % 2 for k_i in k]
    self.key = v2b(bits)
```

Each bit `b_i` of the 256-bit AES key is encrypted as `k0_i = a_i * r + (2 * b_noise + b_i)`. The server multiplies `k0_i` by our supplied `k1_i`, reduces modulo `r`, and takes the parity `(k_i % r) % 2` as the new key bit. The only check on `k1_i` is `r < k1_i <= 2**384 * r`.

### Flag Encryption (`encrypt_flag`)

```python
enc_flag = self._aes_encrypt(flag)   # AES-256-ECB + PKCS#7 padding
m = b2n(enc_flag)
c = pow(m, self.e, self.n)
return self.n, self.e, c
```

<details markdown="1">
<summary>Full server.py source</summary>

```python
#!/usr/bin/env python3

from ast import literal_eval
from secrets import randbits

from Crypto.Cipher import AES
from Crypto.Util.number import getPrime, isPrime
from Crypto.Util.Padding import pad


A, B, P, R = 384, 256, 1024, 640

def a() -> int: return randbits(A)
def b() -> int: return randbits(B)

def n2v(n: int, k: int = B) -> list[int]: return list(map(int, f'{n:0{k}b}'))
def v2n(v: list[int]) -> int: return int(''.join(map(str, v)), 2)
def n2b(n: int, k: int = B // 8) -> bytes: return n.to_bytes(k, 'big')
def b2n(b: bytes) -> int: return int.from_bytes(b, 'big')
def v2b(v: list[int]) -> bytes: return n2b(v2n(v))
def b2v(b: bytes) -> list[int]: return n2v(b2n(b))


class Server:
    def __init__(self):
        self.r = getPrime(R)
        p, q = self.gen_prime(), self.gen_prime()
        self.n, self.e = p * q, 65537
        self.key = n2b(b())

    def gen_prime(self) -> int:
        while True:
            if (p := a() * self.r + b()).bit_length() == P and isPrime(p):
                return p

    def _public_key(self, private_key: list[int]) -> list[int]:
        m = [2 * b() + int(b_i) for b_i in private_key]
        return [a() * self.r + m_i for m_i in m]

    def update_key(self, k1: list[int]):
        k0 = self._public_key(b2v(self.key))
        assert isinstance(k1, list) and all(isinstance(k1_i, int) for k1_i in k1)
        assert len(k0) == len(k1)
        assert all(self.r < k1_i <= 2 ** A * self.r for k1_i in k1)
        k = [k0_i * k1_i for k0_i, k1_i in zip(k0, k1)]
        bits = [(k_i % self.r) % 2 for k_i in k]
        self.key = v2b(bits)

    def _aes_encrypt(self, pt: bytes) -> bytes:
        cipher = AES.new(self.key, AES.MODE_ECB)
        return cipher.encrypt(pad(pt, AES.block_size))

    def encrypt_flag(self) -> tuple[int, int, int]:
        try:
            with open('flag.txt', 'rb') as f:
                flag = f.read().strip()
        except FileNotFoundError:
            flag = b'HTB{f4k3_fl4g_f0r_t3st1ng}'

        enc_flag = self._aes_encrypt(flag)
        m = b2n(enc_flag)
        c = pow(m, self.e, self.n)
        return self.n, self.e, c


def menu() -> int:
    print('Choose an option:')
    print('1. Generate prime')
    print('2. Update key')
    print('3. Encrypt flag')
    print('4. Exit')
    try:
        return int(input('> '))
    except ValueError:
        return 4


if __name__ == '__main__':
    server = Server()

    while (option := menu()) != 4:
        if option == 1:
            print("It's raining primes!")
            print(server.gen_prime())
        elif option == 2:
            try:
                c1 = literal_eval(input('Encrypted key:\n'))
                server.update_key(c1)
            except AssertionError:
                break
        elif option == 3:
            print('Encrypted flag:')
            print(server.encrypt_flag())
```

</details>

---

## Exploitation

### 1. Recovering `r` via Approximate GCD (SDA Lattice)

Each prime from option 1 satisfies:

```text
x_i = a_i * r + b_i,   0 <= b_i < 2^256 << r ≈ 2^640
```

Finding `r` from multiple `x_i` is the **Approximate Common Divisor (AGCD)** problem. Using `t = 8` samples `x_0, ..., x_7`, we build the Simultaneous Diophantine Approximation (SDA) lattice:

```
| 2^257   x1    x2   ...  x7 |
|   0    -x0     0   ...   0 |
|   0     0    -x0   ...   0 |
|  ...                       |
|   0     0      0   ... -x0 |
```

The integer linear combination `(a_0, a_1, ..., a_7) * M` produces:

```text
(a_0 * 2^257, a_0*b_1 - a_1*b_0, ..., a_0*b_7 - a_7*b_0)
```

Each coordinate is about 641 bits, which is much shorter than the lattice determinant, so LLL finds this vector. Dividing the first entry by `2**257` gives `a_0`, and since `b_0 < r`, we get `r = x_0 // a_0` exactly. We verify `r` by checking that `x_i % r < 2**257` for every sample.

### 2. Forcing the AES Key to Zero

Once `r` is known, we can abuse `update_key` by sending `k1 = [r + 2] * 256`.

- It passes the bound check `r < r + 2 <= 2**384 * r`.
- Modulo `r`, `k0_i = m_i` where `m_i = 2 * b_noise + b_i < 2**257`.
- Therefore:

```text
k_i mod r = m_i * (r + 2) mod r = 2 * m_i
```

Because `2 * m_i < 2**258 < r`, no modular reduction wraps around. Every `2 * m_i` is even, so `(k_i % r) % 2 == 0` for all 256 bits, resetting `self.key` to `b"\x00" * 32`.

### 3. Factoring `n` Using `r`

Writing `p = a_p * r + b_p` and `q = a_q * r + b_q`, their product is:

```text
n = (a_p * a_q) * r^2 + (a_p * b_q + a_q * b_p) * r + b_p * b_q
```

Since `b_p * b_q < 2**512 < r` and `a_p * b_q + a_q * b_p` is around 640 bits, expanding `n` in base `r`:

```python
c0 = n % r
c1 = (n // r) % r
c2 = n // r ** 2
```

gives the coefficients of `f(x) = c2 * x^2 + c1 * x + c0` with `f(r) = n`. A small carry from the middle term into `c2` is handled by testing `(c2 - k, c1 + k * r)` for `k in range(4)`.

Factoring `f(x)` over ℤ with SymPy's `factor_list` yields `(a_p * x + b_p)(a_q * x + b_q)`, and evaluating a linear factor at `x = r` recovers `p`.

### 4. Decrypting the Flag

With `p` and `q = n // p`:

1. Compute `d = pow(e, -1, (p - 1) * (q - 1))`.
2. Recover `m = pow(c, d, n)` and convert `m` to a 16-byte-aligned big-endian byte string `ct`.
3. Decrypt `ct` with `AES.new(bytes(32), AES.MODE_ECB)` and strip PKCS#7 padding to obtain the flag.

---

## Full Solver

```python
#!/usr/bin/env python3
# usage: python3 solve2.py            (local)
#        python3 solve2.py HOST PORT  (remote)
import sys
from fpylll import IntegerMatrix, LLL
from sympy import symbols, Poly, factor_list
from Crypto.Cipher import AES
from Crypto.Util.Padding import unpad
from pwn import process, remote, context
context.log_level = 'error'

io = remote(sys.argv[1], int(sys.argv[2])) if len(sys.argv) > 2 else \
     process(['python3', 'server.py'], cwd='crypto_raining_primes')

def gen():
    io.sendlineafter(b'> ', b'1'); io.recvline()
    return int(io.recvline())

# 1. AGCD (SDA lattice) -> r
xs = [gen() for _ in range(8)]
t = len(xs)
M = IntegerMatrix(t, t)
M[0, 0] = 2 ** 257
for i in range(1, t):
    M[0, i] = xs[i]; M[i, i] = -xs[0]
LLL.reduction(M)
for row in range(t):
    a0 = abs(M[row, 0]) // 2 ** 257
    if a0:
        r = xs[0] // a0
        if all(x % r < 2 ** 257 for x in xs): break
print('[+] r bits', r.bit_length())

# 2. key -> all zeros: (m*(r+2)) mod r = 2m (even)
io.sendlineafter(b'> ', b'2')
io.sendlineafter(b'Encrypted key:\n', str([r + 2] * 256).encode())

# 3. get flag ct
io.sendlineafter(b'> ', b'3'); io.recvline()
n, e, c = eval(io.recvline())

# 4. factor n as polynomial in r
x = symbols('x')
c0 = n % r; c1 = (n // r) % r; c2 = n // r ** 2
p = None
for k in range(4):
    f = Poly((c2 - k) * x**2 + (c1 + k * r) * x + c0, x)
    fac = factor_list(f)[1]
    for g, _ in fac:
        if g.degree() == 1:
            cand = int(g.eval(r))
            if 1 < abs(cand) < n and n % abs(cand) == 0:
                p = abs(cand); break
    if p: break
q = n // p
m = pow(c, pow(e, -1, (p - 1) * (q - 1)), n)
ct = m.to_bytes((m.bit_length() + 7) // 8 + (-((m.bit_length() + 7) // 8) % 16), 'big')
print(unpad(AES.new(bytes(32), AES.MODE_ECB).decrypt(ct), 16).decode())
```

---

## Key Takeaways

1. Leaking multiple primes of the form `a * r + b` with small `b` creates an AGCD instance that LLL can solve.
2. `update_key` accepts any `k1` in `(r, 2**384 * r]`, so multiplying by `r + 2` doubles the plaintext noise modulo `r` and forces every parity bit to `0`.
3. Once `r` is known, `n` behaves like a low-degree integer polynomial in `r` that factors directly over ℤ[x].
