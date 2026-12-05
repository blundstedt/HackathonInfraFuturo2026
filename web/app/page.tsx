const etapas = [
  {
    nombre: "Sembrar",
    futuro: true,
    descripcion:
      "A futuro, podrás consultar qué se siembra en tu zona y cómo se mueven los precios para decidir qué cultivar.",
  },
  {
    nombre: "Vender",
    descripcion:
      "Compara las ofertas por tu cosecha y guarda lo que acuerdes con el comprador.",
  },
  {
    nombre: "Cobrar",
    descripcion:
      "Envía una foto de la liquidación para revisar si el pago y los descuentos coinciden con lo que acordaste.",
  },
];

export default function Home() {
  return (
    <div className="sitio">
      <header className="cabecera">
        <p className="marca">
          <span className="brote" aria-hidden="true" />
          Acordao AI
        </p>
        <p className="estado">En desarrollo</p>
      </header>

      <main>
        <section className="portada" aria-labelledby="eslogan">
          <div className="portada-texto">
            <h1 id="eslogan">Tu palabra vale.</h1>
            <p>
              Estamos creando un asistente inteligente para agricultores.
              Podrás usar audios y fotos por WhatsApp para comparar ofertas y
              revisar si te pagaron lo acordado.
            </p>
          </div>
        </section>

        <section className="cosecha" aria-labelledby="etapas">
          <h2 id="etapas">De la siembra al pago</h2>
          <ol className="etapas" role="list">
            {etapas.map(({ nombre, futuro, descripcion }) => (
              <li key={nombre}>
                <h3>{nombre}</h3>
                {futuro && <p className="futuro">Visión futura</p>}
                <p>{descripcion}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </div>
  );
}
