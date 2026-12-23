//! Dibujar un cuadro: poner imágenes una sobre otra y hacer las transiciones. Todo en YUV 4:2:0, que es lo que comen los
//! codificadores: así un cuadro sin efectos pasa derecho, sin convertir colores.

use super::corte::Transicion;

const NEGRO: (u8, u8) = (16, 128);
const BLANCO: (u8, u8) = (235, 128);

#[derive(Clone)]
pub struct Lienzo {
    pub w: usize,
    pub h: usize,
    /// Plano Y (w × h) y después U y V (la mitad de cada lado).
    pub datos: Vec<u8>,
}

/// Una imagen ya escalada y su lugar en el lienzo. Medidas y posición, siempre pares.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Lugar {
    pub x: usize,
    pub y: usize,
    pub w: usize,
    pub h: usize,
}

impl Lugar {
    pub fn bytes(&self) -> usize {
        self.w * self.h * 3 / 2
    }
}

fn mezclar(d: &mut [u8], s: &[u8], a: u32) {
    if a >= 256 {
        d.copy_from_slice(s);
    } else if a > 0 {
        for (d, s) in d.iter_mut().zip(s) {
            *d = ((*d as u32 * (256 - a) + *s as u32 * a + 128) >> 8) as u8;
        }
    }
}

fn a256(x: f64) -> u32 {
    (x.clamp(0.0, 1.0) * 256.0).round() as u32
}

fn par(x: f64) -> usize {
    ((x / 2.0).round() as usize) * 2
}

impl Lienzo {
    pub fn negro(w: usize, h: usize) -> Lienzo {
        let mut datos = vec![NEGRO.0; w * h];
        datos.resize(w * h * 3 / 2, NEGRO.1);
        Lienzo { w, h, datos }
    }

    /// (dónde empieza, ancho, alto, divisor) de cada plano.
    fn planos(w: usize, h: usize) -> [(usize, usize, usize, usize); 3] {
        [(0, w, h, 1), (w * h, w / 2, h / 2, 2), (w * h + w * h / 4, w / 2, h / 2, 2)]
    }

    /// Pone una imagen encima. `alfa`: transparencia propia, un byte por punto (los logos en PNG).
    pub fn poner(&mut self, img: &[u8], l: Lugar, alfa: Option<&[u8]>, opacidad: f64) {
        let a = a256(opacidad);
        if a == 0 {
            return;
        }
        let propios = Self::planos(self.w, self.h);
        for (p, (base, w, h, div)) in Self::planos(l.w, l.h).into_iter().enumerate() {
            let (dbase, dw, _, _) = propios[p];
            for fila in 0..h {
                let s = &img[base + fila * w..base + (fila + 1) * w];
                let en = dbase + (l.y / div + fila) * dw + l.x / div;
                let d = &mut self.datos[en..en + w];
                match alfa {
                    None => mezclar(d, s, a),
                    Some(alfa) => {
                        for x in 0..w {
                            let k = alfa[fila * div * l.w + x * div] as u32;
                            // 255 tiene que ser del todo opaco.
                            let k = (k + (k >> 7)) * a / 256;
                            d[x] = ((d[x] as u32 * (256 - k) + s[x] as u32 * k + 128) >> 8) as u8;
                        }
                    }
                }
            }
        }
    }

    fn hacia(&mut self, color: (u8, u8), cuanto: f64) {
        let a = a256(cuanto);
        let (y, uv) = self.datos.split_at_mut(self.w * self.h);
        for (plano, c) in [(y, color.0), (uv, color.1)] {
            for d in plano {
                *d = ((*d as u32 * (256 - a) + c as u32 * a + 128) >> 8) as u8;
            }
        }
    }

    /// Deja en `self` el paso de `self` a `b`. `t` va de 0 a 1.
    pub fn pasar(&mut self, b: &Lienzo, tipo: Transicion, t: f64) {
        let (w, h) = (self.w, self.h);
        match tipo {
            Transicion::Fundido => mezclar(&mut self.datos, &b.datos, a256(t)),
            Transicion::Negro | Transicion::Blanco => {
                let color = if tipo == Transicion::Negro { NEGRO } else { BLANCO };
                if t >= 0.5 {
                    self.datos.copy_from_slice(&b.datos);
                }
                self.hacia(color, if t < 0.5 { t * 2.0 } else { (1.0 - t) * 2.0 });
            }
            Transicion::BarridoIzq => self.copiar_columnas(b, |_| (w - par(w as f64 * t).min(w), w)),
            Transicion::BarridoDer => self.copiar_columnas(b, |_| (0, par(w as f64 * t).min(w))),
            Transicion::Circulo => {
                let r = t * ((w * w + h * h) as f64).sqrt() / 2.0;
                self.copiar_columnas(b, |y| {
                    let dy = y as f64 + 0.5 - h as f64 / 2.0;
                    let medio = (r * r - dy * dy).max(0.0).sqrt();
                    let c = w as f64 / 2.0;
                    (par((c - medio).max(0.0)).min(w), par((c + medio).min(w as f64)).min(w))
                })
            }
            Transicion::Empuje => {
                let corrido = par(w as f64 * t).min(w);
                for (base, pw, ph, div) in Self::planos(w, h) {
                    let k = corrido / div;
                    for fila in 0..ph {
                        let en = base + fila * pw;
                        self.datos.copy_within(en + k..en + pw, en);
                        self.datos[en + pw - k..en + pw].copy_from_slice(&b.datos[en..en + k]);
                    }
                }
            }
        }
    }

    /// Copia de `b` las columnas `[desde, hasta)` que diga la función para cada fila.
    fn copiar_columnas(&mut self, b: &Lienzo, f: impl Fn(usize) -> (usize, usize)) {
        for (base, pw, ph, div) in Self::planos(self.w, self.h) {
            for fila in 0..ph {
                let (x0, x1) = f(fila * div);
                let (x0, x1) = (x0 / div, x1 / div);
                if x1 > x0 {
                    let en = base + fila * pw;
                    self.datos[en + x0..en + x1].copy_from_slice(&b.datos[en + x0..en + x1]);
                }
            }
        }
    }
}

/// Dónde va una imagen de `iw`×`ih`: entera (con bordes) o llenando el cuadro (lo que sobra se corta después de escalar).
/// Devuelve el lugar y a qué tamaño hay que escalarla.
pub fn encajar(iw: u32, ih: u32, w: usize, h: usize, llenar: bool) -> (Lugar, (usize, usize)) {
    let (iw, ih) = (iw.max(1) as f64, ih.max(1) as f64);
    let (kx, ky) = (w as f64 / iw, h as f64 / ih);
    if llenar {
        let k = kx.max(ky);
        return (Lugar { x: 0, y: 0, w, h }, (par(iw * k).max(w), par(ih * k).max(h)));
    }
    let k = kx.min(ky);
    let (sw, sh) = (par(iw * k).clamp(2, w), par(ih * k).clamp(2, h));
    (Lugar { x: (w - sw) / 4 * 2, y: (h - sh) / 4 * 2, w: sw, h: sh }, (sw, sh))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn liso(w: usize, h: usize, y: u8) -> Lienzo {
        let mut l = Lienzo::negro(w, h);
        l.datos[..w * h].fill(y);
        l
    }

    #[test]
    fn encaja() {
        assert_eq!(encajar(1080, 1920, 1920, 1080, false), (Lugar { x: 656, y: 0, w: 608, h: 1080 }, (608, 1080)));
        assert_eq!(encajar(1080, 1920, 1920, 1080, true), (Lugar { x: 0, y: 0, w: 1920, h: 1080 }, (1920, 3414)));
        assert_eq!(encajar(1920, 1080, 1280, 720, false).0, Lugar { x: 0, y: 0, w: 1280, h: 720 });
    }

    #[test]
    fn transiciones() {
        let (a, b) = (liso(16, 8, 50), liso(16, 8, 200));
        let en = |t: Transicion, k: f64| {
            let mut r = a.clone();
            r.pasar(&b, t, k);
            r.datos[4 * 16..5 * 16].to_vec()
        };
        assert!(en(Transicion::Fundido, 0.5).iter().all(|x| *x == 125));
        assert!(en(Transicion::Negro, 0.5).iter().all(|x| *x == 16));
        assert!(en(Transicion::Blanco, 0.5).iter().all(|x| *x == 235));
        let izq = en(Transicion::BarridoIzq, 0.25);
        assert_eq!((izq[11], izq[12]), (50, 200));
        let der = en(Transicion::BarridoDer, 0.25);
        assert_eq!((der[3], der[4]), (200, 50));
        let emp = en(Transicion::Empuje, 0.5);
        assert_eq!((emp[7], emp[8]), (50, 200));
        let cir = en(Transicion::Circulo, 0.4);
        assert_eq!((cir[0], cir[8], cir[15]), (50, 200, 50));
        for t in [Transicion::Fundido, Transicion::Negro, Transicion::BarridoIzq, Transicion::BarridoDer, Transicion::Empuje, Transicion::Circulo] {
            assert!(en(t, 0.0).iter().all(|x| *x == 50) && en(t, 1.0).iter().all(|x| *x == 200), "{t:?}");
        }
    }

    #[test]
    fn poner_con_transparencia() {
        let mut l = liso(8, 8, 16);
        let img = liso(4, 4, 216).datos;
        let lugar = Lugar { x: 2, y: 2, w: 4, h: 4 };
        l.poner(&img, lugar, None, 0.5);
        assert_eq!((l.datos[2 * 8 + 1], l.datos[2 * 8 + 2], l.datos[2 * 8 + 6]), (16, 116, 16));
        let mut alfa = vec![0u8; 16];
        alfa[..4].fill(255);
        let mut l = liso(8, 8, 16);
        l.poner(&img, lugar, Some(&alfa), 1.0);
        assert_eq!((l.datos[2 * 8 + 2], l.datos[3 * 8 + 2]), (216, 16));
    }
}
