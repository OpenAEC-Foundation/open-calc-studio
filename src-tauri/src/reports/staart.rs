//! Gedeelde staartberekening voor de Typst-rapporten (Bouw 1, IBIS, directie).
//!
//! Spiegel van `computeKostprijsBreakdown` en de eerste ronde van
//! `computeStaartItemBreakdowns` in `src/services/calculation/calculator.ts`:
//! de kostprijskolommen en de opslag-cascade excl. btw (inclusief afronding).
//! De btw rekent elk rapport daarna zelf over het excl-eindbedrag.

use super::CostItem;

/// Kostprijskolommen (loon, materiaal, materieel, stelpost, onderaanneming).
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub(super) struct Kolommen {
    pub loon: f64,
    pub materiaal: f64,
    pub materieel: f64,
    pub stelpost: f64,
    pub onderaanneming: f64,
}

impl Kolommen {
    pub fn totaal(&self) -> f64 {
        self.loon + self.materiaal + self.materieel + self.stelpost + self.onderaanneming
    }

    fn add(&mut self, other: Kolommen) {
        self.loon += other.loon;
        self.materiaal += other.materiaal;
        self.materieel += other.materieel;
        self.stelpost += other.stelpost;
        self.onderaanneming += other.onderaanneming;
    }
}

/// Kostprijskolommen uit de geprijsde regels; zie `computeKostprijsBreakdown`.
/// Een begrotings-/bewakingspost zonder (geprijsde) kinderen telt met zijn
/// eigen prijs mee.
pub(super) fn kostprijs_kolommen(items: &[CostItem]) -> Kolommen {
    use std::collections::HashMap;
    let mut child_totals: HashMap<&str, f64> = HashMap::new();
    for it in items {
        if let Some(pid) = it.parent_id.as_deref() {
            if !it.row_type.starts_with("staart_") {
                *child_totals.entry(pid).or_default() += it.total;
            }
        }
    }
    let mut out = Kolommen::default();
    for it in items {
        let own_post = (it.row_type == "begrotingspost" || it.row_type == "bewakingspost")
            && child_totals.get(it.id.as_str()).copied().unwrap_or(0.0) == 0.0;
        if it.row_type != "regel" && !own_post {
            continue;
        }
        let qty = it.quantity.unwrap_or(0.0);
        let lab = it.labor_price.unwrap_or(0.0);
        let mat_price = it.norm_unit_price.unwrap_or(0.0)
            + if own_post { it.material_price.unwrap_or(0.0) } else { 0.0 };
        let total = it.total;
        let rt = it.resource_type.as_deref().unwrap_or("");
        if rt == "onderaannemer" {
            out.onderaanneming += total;
            continue;
        }
        let split_loon = lab * qty;
        let split_mat = mat_price * qty;
        let split_sum = split_loon + split_mat;
        let used_split = (split_sum - total).abs() < 0.01 && split_sum > 0.0;
        let mut loon_amt = if used_split { split_loon } else { 0.0 };
        let mut mat_amt = if used_split { split_mat } else { total };
        // Prijsafronding (#83): zie computeKostprijsBreakdown. Afgerond totaal
        // van een kale post of WpCalc-regel: splitsing naar rato.
        let wp_model = own_post || lab > 0.0 || it.norm_quantity.unwrap_or(0.0) == 0.0;
        let ruis = 1e-9 * (split_loon.abs() + split_mat.abs()).max(1.0);
        if wp_model && split_sum > 0.0 && (split_sum - total).abs() > ruis {
            loon_amt = total * split_loon / split_sum;
            mat_amt = total - loon_amt;
        }
        out.loon += loon_amt;
        match rt {
            "arbeid" => out.loon += mat_amt,
            "materieel" => out.materieel += mat_amt,
            "overig" => out.stelpost += mat_amt,
            _ => out.materiaal += mat_amt,
        }
    }
    out
}

/// Som van de directe kinderen van een rij. Is die 0 (geen kinderen, of
/// alleen een tekstregel), dan telt de rij met haar eigen bedrag.
pub(super) fn kinderen_totaal(item: &CostItem, items: &[&CostItem]) -> f64 {
    items
        .iter()
        .filter(|i| i.parent_id.as_deref() == Some(item.id.as_str()))
        .map(|i| i.total)
        .sum()
}

/// Kostprijskolommen van één rapportrij met alles eronder, met dezelfde
/// splitsing als [`kostprijs_kolommen`].
pub(super) fn rij_kolommen(item: &CostItem, items: &[&CostItem]) -> Kolommen {
    let mut out = Kolommen::default();
    let mut stack: Vec<&CostItem> = vec![item];
    while let Some(row) = stack.pop() {
        if kinderen_totaal(row, items) == 0.0 {
            out.add(kostprijs_kolommen(std::slice::from_ref(row)));
        }
        stack.extend(
            items
                .iter()
                .copied()
                .filter(|i| i.parent_id.as_deref() == Some(row.id.as_str())),
        );
    }
    out
}

/// Bijdrage van één staartregel.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub(super) struct Stap {
    pub loon: f64,
    pub materiaal: f64,
    pub materieel: f64,
    pub onderaanneming: f64,
    /// Grondslag waarover het percentage gaat (0 bij afronding).
    pub bedrag: f64,
    /// Het bedrag dat deze regel toevoegt.
    pub post: f64,
}

/// Lopende opslag-cascade excl. btw, in de volgorde van de staartregels.
pub(super) struct Cascade {
    kp: Kolommen,
    /// Grondslag voor een vlakke (BasCalc) staart en beginstand van `cumulatief`.
    start: f64,
    running: Kolommen,
    pub cumulatief: f64,
}

impl Cascade {
    /// `start` = het bedrag waarmee de cascade begint (de directe kosten).
    pub fn new(kp: Kolommen, start: f64) -> Self {
        Cascade { kp, start, running: kp, cumulatief: start }
    }

    /// Verwerk één niet-btw-staartregel; btw-regels leveren niets op.
    pub fn apply(&mut self, si: &CostItem) -> Stap {
        let pct = si.staart_percentage.unwrap_or(0.0) / 100.0;
        // Vlakke staart (BasCalc): over de directe kosten i.p.v. cascade.
        let vlak = si.staart_basis.as_deref() == Some("kostprijs");
        let mut s = Stap::default();
        match si.row_type.as_str() {
            "staart_ak_oa" => {
                // Standaard alleen over de onderaanneming; bij "cumulatief"
                // tellen de opslagen erboven mee (zie calculator.ts).
                let base = if si.staart_basis.as_deref() == Some("cumulatief") {
                    self.kp.onderaanneming + (self.cumulatief - self.start)
                } else {
                    self.running.onderaanneming
                };
                let v = base * pct;
                s.bedrag = base;
                s.onderaanneming = v;
                s.post = v;
                self.running.onderaanneming += v;
            }
            "staart_abk" | "staart_garanties" | "staart_wvpm" => {
                let b = if vlak { self.kp } else { self.running };
                s.bedrag = b.loon + b.materiaal + b.materieel;
                s.loon = b.loon * pct;
                s.materiaal = b.materiaal * pct;
                s.materieel = b.materieel * pct;
                s.post = s.loon + s.materiaal + s.materieel;
                if !vlak {
                    self.running.loon += s.loon;
                    self.running.materiaal += s.materiaal;
                    self.running.materieel += s.materieel;
                }
            }
            "staart_risico" | "staart_winst" | "staart_verzekering"
            | "staart_ukk" | "staart_ak" | "staart_wr" => {
                s.bedrag = if vlak { self.start } else { self.cumulatief };
                s.post = s.bedrag * pct;
            }
            "staart_afronding" => {
                // Zelfde volgorde als de app: een vast bedrag gaat voor.
                // Daarna het doelbedrag (precies op het gewenste excl-bedrag
                // sluiten); anders (automatische stap) het bedrag dat de app
                // al op de regel heeft gezet.
                s.post = match (si.staart_vast_bedrag, si.staart_doelbedrag) {
                    (Some(vast), _) => vast,
                    (None, Some(doel)) => doel - self.cumulatief,
                    (None, None) => si.total,
                };
            }
            _ => {}
        }
        self.cumulatief += s.post;
        s
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn items(v: serde_json::Value) -> Vec<CostItem> {
        serde_json::from_value(v).expect("CostItems parsen")
    }

    #[test]
    fn abk_gaat_niet_over_onderaanneming() {
        // 1000 arbeid + 1000 onderaanneming, AK OA 9%, ABK 6%: ABK = 60.
        let its = items(serde_json::json!([
            { "id": "h", "rowType": "chapter", "parentId": null, "total": 2000.0 },
            { "id": "a", "rowType": "regel", "parentId": "h", "total": 1000.0, "resourceType": "arbeid" },
            { "id": "o", "rowType": "regel", "parentId": "h", "total": 1000.0, "resourceType": "onderaannemer" },
            { "id": "s1", "rowType": "staart_ak_oa", "parentId": null, "staartPercentage": 9.0 },
            { "id": "s2", "rowType": "staart_abk", "parentId": null, "staartPercentage": 6.0 },
        ]));
        let kp = kostprijs_kolommen(&its);
        assert_eq!(kp.loon, 1000.0);
        assert_eq!(kp.onderaanneming, 1000.0);
        let mut c = Cascade::new(kp, kp.totaal());
        assert!((c.apply(&its[3]).post - 90.0).abs() < 1e-9);
        let abk = c.apply(&its[4]);
        assert!((abk.post - 60.0).abs() < 1e-9);
        assert!((abk.bedrag - 1000.0).abs() < 1e-9);
        assert!((c.cumulatief - 2150.0).abs() < 1e-9);
    }

    #[test]
    fn ak_oa_telt_opslagen_erboven_alleen_mee_op_keuze() {
        let its = items(serde_json::json!([
            { "id": "a", "rowType": "regel", "parentId": null, "total": 1000.0, "resourceType": "arbeid" },
            { "id": "o", "rowType": "regel", "parentId": null, "total": 1000.0, "resourceType": "onderaannemer" },
            { "id": "s1", "rowType": "staart_abk", "parentId": null, "staartPercentage": 6.0 },
            { "id": "s2", "rowType": "staart_ak_oa", "parentId": null, "staartPercentage": 10.0 },
            { "id": "s3", "rowType": "staart_ak_oa", "parentId": null, "staartPercentage": 10.0, "staartBasis": "cumulatief" },
        ]));
        let kp = kostprijs_kolommen(&its);
        let mut zonder = Cascade::new(kp, kp.totaal());
        zonder.apply(&its[2]);
        assert!((zonder.apply(&its[3]).bedrag - 1000.0).abs() < 1e-9);
        let mut met = Cascade::new(kp, kp.totaal());
        met.apply(&its[2]);
        let s = met.apply(&its[4]);
        assert!((s.bedrag - 1060.0).abs() < 1e-9);
        assert!((s.post - 106.0).abs() < 1e-9);
    }

    #[test]
    fn vlakke_staart_rekent_over_de_kostprijs() {
        let its = items(serde_json::json!([
            { "id": "a", "rowType": "regel", "parentId": null, "total": 1000.0, "resourceType": "arbeid" },
            { "id": "s1", "rowType": "staart_abk", "parentId": null, "staartPercentage": 10.0, "staartBasis": "kostprijs" },
            { "id": "s2", "rowType": "staart_winst", "parentId": null, "staartPercentage": 10.0, "staartBasis": "kostprijs" },
        ]));
        let kp = kostprijs_kolommen(&its);
        let mut c = Cascade::new(kp, kp.totaal());
        assert!((c.apply(&its[1]).post - 100.0).abs() < 1e-9);
        // Vlak: winst over 1000, niet over 1100.
        assert!((c.apply(&its[2]).post - 100.0).abs() < 1e-9);
        assert!((c.cumulatief - 1200.0).abs() < 1e-9);
    }

    #[test]
    fn afronding_doelbedrag_en_vast_bedrag() {
        let its = items(serde_json::json!([
            { "id": "a", "rowType": "regel", "parentId": null, "total": 800.0, "resourceType": "arbeid" },
            { "id": "d", "rowType": "staart_afronding", "parentId": null, "staartDoelbedrag": 850.0, "total": 12.0 },
            { "id": "v", "rowType": "staart_afronding", "parentId": null, "total": -3.5 },
        ]));
        let kp = kostprijs_kolommen(&its);
        let mut c = Cascade::new(kp, kp.totaal());
        assert!((c.apply(&its[1]).post - 50.0).abs() < 1e-9);
        assert!((c.apply(&its[2]).post + 3.5).abs() < 1e-9);
    }

    #[test]
    fn afronding_vast_bedrag_gaat_voor_doelbedrag() {
        // Beide gezet: de app rekent met het vaste bedrag.
        let its = items(serde_json::json!([
            { "id": "a", "rowType": "regel", "parentId": null, "total": 800.0, "resourceType": "arbeid" },
            { "id": "b", "rowType": "staart_afronding", "parentId": null,
              "staartVastBedrag": 7.5, "staartDoelbedrag": 850.0, "total": 7.5 },
        ]));
        let kp = kostprijs_kolommen(&its);
        let mut c = Cascade::new(kp, kp.totaal());
        assert!((c.apply(&its[1]).post - 7.5).abs() < 1e-9);
        assert!((c.cumulatief - 807.5).abs() < 1e-9);
    }

    #[test]
    fn post_zonder_kinderen_telt_met_eigen_prijs() {
        let its = items(serde_json::json!([
            { "id": "p", "rowType": "begrotingspost", "parentId": null, "total": 500.0,
              "quantity": 10.0, "laborPrice": 20.0, "materialPrice": 30.0 },
        ]));
        let kp = kostprijs_kolommen(&its);
        assert_eq!(kp.loon, 200.0);
        assert_eq!(kp.materiaal, 300.0);
    }
}
