/**
 * Release van het gedeelde OpenAEC IFCX-schema die deze versie van Calc schrijft
 * (github.com/OpenAEC-Foundation/ifcx-schema, elke vrijdag een release, jaar.week.patch).
 *
 * Bewust een vast nummer: zo verandert het schema niet terwijl je ermee bouwt. Het moet een
 * bestaande release zijn, en vóór een release van Calc een waarin `parts/open-calc-studio.ifcx`
 * gelijk is aan `docs/ifcx/open-calc-studio.ifcx` hier. 2026.52.0 heeft dat deel nog niet (#222).
 */
export const IFCX_SCHEMA_VERSION = '2026.52.0';

export const ifcxSchemaUrl = (version: string): string =>
  `https://github.com/OpenAEC-Foundation/ifcx-schema/releases/download/v${version}/openaec.ifcx`;

/**
 * Indeling van het Calc-deel in het bestand. Alleen verhogen als een oudere Calc het bestand
 * verkeerd zou lezen (een veld krijgt een andere naam of betekenis); een hogere indeling dan
 * de app kent wordt geweigerd in plaats van half gelezen. Een nieuw veld erbij telt niet, een nieuwe
 * soort regel wel: een oudere Calc zou die als gewone post lezen.
 */
export const IFCX_LAYOUT = 1;
