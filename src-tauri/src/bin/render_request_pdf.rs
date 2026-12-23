fn main() {
    let mut args = std::env::args().skip(1);
    let input = args.next().expect("request.json");
    let out = args.next().expect("out.pdf");
    let request: app_lib::reports::ReportRequest = serde_json::from_str(&std::fs::read_to_string(&input).unwrap()).unwrap();
    let bytes = if input.contains("generate_ibis") { app_lib::reports::ibis::generate_ibis_typst(&request) } else { app_lib::reports::generator::generate_bytes(&request) };
    std::fs::write(&out, bytes.unwrap()).unwrap();
}
