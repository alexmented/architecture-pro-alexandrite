const { NodeSDK } = require('@opentelemetry/sdk-node');
const { getNodeAutoInstrumentations } = require('@opentelemetry/auto-instrumentations-node');
const { JaegerExporter } = require('@opentelemetry/exporter-jaeger');
const { Resource } = require('@opentelemetry/resources');
const { SemanticResourceAttributes } = require('@opentelemetry/semantic-conventions');
const opentelemetry = require('@opentelemetry/api');

const jaegerExporter = new JaegerExporter({
  endpoint: process.env.JAEGER_ENDPOINT || 'http://localhost:14268/api/traces',
});

const sdk = new NodeSDK({
  resource: new Resource({
    [SemanticResourceAttributes.SERVICE_NAME]: 'service-a',
    [SemanticResourceAttributes.SERVICE_VERSION]: '1.0.0',
  }),
  traceExporter: jaegerExporter,
  instrumentations: [getNodeAutoInstrumentations()],
});

sdk.start();

const express = require('express');
const axios = require('axios');
const app = express();
const port = 8080;

app.use(express.json());

app.get('/', async (req, res) => {
  const tracer = opentelemetry.trace.getTracer('service-a');
  
  const span = tracer.startSpan('calculate-and-order');
  
  try {
    span.setAttributes({
      'service.name': 'service-a',
      'operation.type': 'calculation'
    });
    
    const calculationResult = Math.floor(Math.random() * 1000) + 1;
    span.addEvent('calculation-completed', { result: calculationResult });
    
    console.log(`Service A: Calculated value: ${calculationResult}`);
    
    const orderSpan = tracer.startSpan('call-service-b', { parent: span });
    try {
      orderSpan.setAttributes({
        'http.method': 'GET',
        'http.url': 'http://service-b:8080/order',
        'service.target': 'service-b'
      });
      
      const orderResponse = await axios.get('http://service-b:8080/order', {
        params: { amount: calculationResult },
        timeout: 5000
      });
      
      orderSpan.setAttributes({
        'http.status_code': orderResponse.status,
        'order.id': orderResponse.data.orderId
      });
      
      console.log(`Service A: Order created: ${JSON.stringify(orderResponse.data)}`);
      
      const result = {
        calculationResult,
        order: orderResponse.data,
        timestamp: new Date().toISOString()
      };
      
      span.setStatus({ code: opentelemetry.SpanStatusCode.OK });
      res.json(result);
      
    } catch (error) {
      orderSpan.recordException(error);
      orderSpan.setStatus({ 
        code: opentelemetry.SpanStatusCode.ERROR, 
        message: error.message 
      });
      throw error;
    } finally {
      orderSpan.end();
    }
    
  } catch (error) {
    console.error('Service A: Error:', error.message);
    span.recordException(error);
    span.setStatus({ 
      code: opentelemetry.SpanStatusCode.ERROR, 
      message: error.message 
    });
    
    res.status(500).json({ 
      error: 'Failed to process calculation and order',
      details: error.message 
    });
  } finally {
    span.end();
  }
});

app.get('/health', (req, res) => {
  res.json({ status: 'healthy', service: 'service-a' });
});

app.listen(port, () => {
  console.log(`Service A listening on port ${port}`);
});

process.on('SIGTERM', () => {
  sdk.shutdown()
    .then(() => console.log('Tracing terminated'))
    .catch((error) => console.log('Error terminating tracing', error))
    .finally(() => process.exit(0));
});
