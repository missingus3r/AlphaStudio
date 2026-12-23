//! El corte tal como llega de la interfaz, y qué se ve y qué se oye en cada momento. Son las mismas cuentas que
//! src/nucleo/mezcla.ts: si cambia una curva allá, cambiarla acá (los casos de las pruebas son los mismos).

use serde::Deserialize;

#[derive(Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Transicion {
    Fundido,
    Negro,
    Blanco,
    BarridoIzq,
    BarridoDer,
    Empuje,
    Circulo,
}

#[derive(Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Encaje {
    Entero,
    Llenar,
}

#[derive(Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum TipoPista {
    Video,
    Audio,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Pista {
    pub id: String,
    pub tipo: TipoPista,
    pub volumen: f64,
    pub mudo: bool,
    pub solo: bool,
    pub oculta: bool,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Clip {
    pub pista: String,
    pub archivo: String,
    pub inicio: i64,
    pub desde: i64,
    pub duracion: i64,
    pub volumen: f64,
    pub fade_in: i64,
    pub fade_out: i64,
    pub transicion: Transicion,
    pub mudo: bool,
    pub encaje: Encaje,
}

impl Clip {
    pub fn fin(&self) -> i64 {
        self.inicio + self.duracion
    }
}

#[derive(Deserialize, Clone, Debug)]
pub struct Corte {
    pub pistas: Vec<Pista>,
    pub clips: Vec<Clip>,
}

#[derive(Debug)]
pub struct Capa {
    pub clip: usize,
    pub opacidad: f64,
    pub entra: Option<Entra>,
}
#[derive(Debug)]
pub struct Entra {
    pub clip: usize,
    pub opacidad: f64,
    pub tipo: Transicion,
    pub avance: f64,
}

fn curva(x: f64) -> f64 {
    (x.clamp(0.0, 1.0) * std::f64::consts::FRAC_PI_2).sin()
}

impl Corte {
    pub fn duracion(&self) -> i64 {
        self.clips.iter().map(Clip::fin).max().unwrap_or(0)
    }

    /// Volumen de un clip en un cuadro (puede ser fraccionario), sin contar el de la pista.
    pub fn ganancia_clip(&self, i: usize, cuadro: f64) -> f64 {
        let x = &self.clips[i];
        let t = cuadro - x.inicio as f64;
        let largo = x.duracion as f64;
        if t < 0.0 || t >= largo || x.mudo {
            return 0.0;
        }
        let mut g = x.volumen;
        if x.fade_in > 0 {
            g *= curva(t / x.fade_in as f64);
        }
        if x.fade_out > 0 {
            g *= curva((largo - t) / x.fade_out as f64);
        }
        for (j, o) in self.clips.iter().enumerate() {
            if j == i || o.pista != x.pista {
                continue;
            }
            if o.inicio < x.inicio && o.fin() > x.inicio {
                let n = (o.fin() - x.inicio) as f64;
                if t < n {
                    g *= curva(t / n);
                }
            } else if o.inicio > x.inicio && o.inicio < x.fin() {
                let n = (x.fin() - o.inicio) as f64;
                let r = largo - t;
                if r < n {
                    g *= curva(r / n);
                }
            }
        }
        g
    }

    pub fn ganancia_pista(&self, id: &str) -> f64 {
        let Some(p) = self.pistas.iter().find(|p| p.id == id) else { return 0.0 };
        if p.mudo || (self.pistas.iter().any(|o| o.solo) && !p.solo) {
            0.0
        } else {
            p.volumen
        }
    }

    fn opacidad(&self, i: usize, cuadro: i64) -> f64 {
        let x = &self.clips[i];
        let t = cuadro - x.inicio;
        let queda = x.duracion - t;
        let mut o: f64 = 1.0;
        if x.fade_in > 0 && t < x.fade_in {
            o = o.min(t as f64 / x.fade_in as f64);
        }
        if x.fade_out > 0 && queda <= x.fade_out {
            o = o.min((queda - 1) as f64 / x.fade_out as f64);
        }
        o.max(0.0)
    }

    /// Las pistas de video que se ven, de abajo hacia arriba.
    fn visibles(&self) -> impl Iterator<Item = &Pista> {
        self.pistas.iter().rev().filter(|p| p.tipo == TipoPista::Video && !p.oculta)
    }

    pub fn se_ve(&self, i: usize) -> bool {
        self.visibles().any(|p| p.id == self.clips[i].pista)
    }

    /// Lo que se dibuja en un cuadro, de abajo hacia arriba.
    pub fn capas(&self, cuadro: i64) -> Vec<Capa> {
        self.visibles()
            .filter_map(|p| {
                let mut aca: Vec<usize> = (0..self.clips.len()).filter(|&i| self.clips[i].pista == p.id && self.clips[i].inicio <= cuadro && cuadro < self.clips[i].fin()).collect();
                aca.sort_by_key(|&i| self.clips[i].inicio);
                let a = *aca.first()?;
                let entra = aca.get(1).map(|&b| {
                    let (ca, cb) = (&self.clips[a], &self.clips[b]);
                    Entra { clip: b, opacidad: self.opacidad(b, cuadro), tipo: cb.transicion, avance: (cuadro - cb.inicio) as f64 / (ca.fin() - cb.inicio) as f64 }
                });
                Some(Capa { clip: a, opacidad: self.opacidad(a, cuadro), entra })
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn dos(extra: serde_json::Value) -> Corte {
        let clip = |inicio: i64| json!({"pista":"v1","archivo":"a","inicio":inicio,"desde":0,"duracion":50,"volumen":1,"fadeIn":0,"fadeOut":0,"transicion":"negro","mudo":false,"encaje":"entero"});
        let mut a = clip(0);
        for (k, v) in extra.as_object().unwrap() {
            a[k] = v.clone();
        }
        let pista = |id: &str, tipo: &str| json!({"id":id,"tipo":tipo,"nombre":"x","volumen":0.8,"mudo":false,"solo":false,"oculta":false});
        serde_json::from_value(json!({"pistas":[pista("v2","video"),pista("v1","video"),pista("a1","audio")],"clips":[a, clip(40)]})).unwrap()
    }

    #[test]
    fn sonido_igual_que_el_visor() {
        let c = dos(json!({}));
        let r = std::f64::consts::FRAC_1_SQRT_2;
        assert!((c.ganancia_clip(0, 45.0) - r).abs() < 1e-9 && (c.ganancia_clip(1, 45.0) - r).abs() < 1e-9);
        assert_eq!((c.ganancia_clip(0, 20.0), c.ganancia_clip(1, 39.0)), (1.0, 0.0));
        let mut c = dos(json!({"volumen":0.5,"fadeIn":10,"fadeOut":10}));
        c.clips.pop();
        assert_eq!((c.ganancia_clip(0, 0.0), c.ganancia_clip(0, 25.0)), (0.0, 0.5));
        assert!((c.ganancia_clip(0, 45.0) - 0.5 * r).abs() < 1e-9);
    }

    #[test]
    fn mudo_y_solo() {
        let mut c = dos(json!({}));
        assert_eq!(c.ganancia_pista("v1"), 0.8);
        c.pistas[2].solo = true;
        assert_eq!((c.ganancia_pista("v1"), c.ganancia_pista("a1")), (0.0, 0.8));
        c.pistas[2].mudo = true;
        assert_eq!(c.ganancia_pista("a1"), 0.0);
    }

    #[test]
    fn capas_y_fades_de_imagen() {
        let mut c = dos(json!({"fadeIn":5}));
        let k = c.capas(45);
        assert_eq!(k.len(), 1);
        let e = k[0].entra.as_ref().unwrap();
        assert_eq!((k[0].clip, e.clip, e.avance, e.tipo), (0, 1, 0.5, Transicion::Negro));
        assert_eq!((c.capas(0)[0].opacidad, c.capas(20)[0].opacidad), (0.0, 1.0));
        c.clips[1].fade_out = 5;
        assert_eq!(c.capas(89)[0].opacidad, 0.0);
        assert!(c.capas(200).is_empty());
        c.pistas[1].oculta = true;
        assert!(c.capas(45).is_empty());
    }
}
