export function startHttpServer({ app, port, initializeSchemas, onListening, onSchemaError }) {
  const server = app.listen(port, onListening);

  Promise.resolve()
    .then(() => initializeSchemas())
    .catch((error) => onSchemaError(error));

  return server;
}
