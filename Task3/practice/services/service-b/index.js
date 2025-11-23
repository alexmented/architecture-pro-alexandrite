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
    [SemanticResourceAttributes.SERVICE_NAME]: 'service-b',
    [SemanticResourceAttributes.SERVICE_VERSION]: '1.0.0',
  }),
  traceExporter: jaegerExporter,
  instrumentations: [getNodeAutoInstrumentations()],
});

sdk.start();

const express = require('express');
const app = express();
const port = 8080;

app.use(express.json());

app.get('/order', (req, res) => {
  const tracer = opentelemetry.trace.getTracer('service-b');
  
  const span = tracer.startSpan('process-order');
  
  try {
    const amount = req.query.amount || Math.floor(Math.random() * 100) + 1;
    
    span.setAttributes({
      'service.name': 'service-b',
      'operation.type': 'order-processing',
      'order.amount': amount
    });
    
    // Simulate order processing time
    const processingTime = Math.floor(Math.random() * 100) + 50;
    
    span.addEvent('order-validation-started');
    
    // Simulate some processing
    const orderId = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const orderStatus = 'confirmed';
    
    span.addEvent('order-created', { 
      orderId: orderId,
      status: orderStatus,
      processingTime: processingTime 
    });
    
    console.log(`Service B: Processing order for amount: ${amount}, orderId: ${orderId}`);
    
    const result = {
      orderId,
      amount: parseInt(amount),
      status: orderStatus,
      processingTime,
      timestamp: new Date().toISOString()
    };
    
    span.setAttributes({
      'order.id': orderId,
      'order.status': orderStatus,
      'order.processing_time_ms': processingTime
    });
    
    span.setStatus({ code: opentelemetry.SpanStatusCode.OK });
    
    // Simulate processing delay
    setTimeout(() => {
      res.json(result);
      span.end();
    }, Math.min(processingTime, 50)); // Cap delay for demo purposes
    
  } catch (error) {
    console.error('Service B: Error processing order:', error.message);
    span.recordException(error);
    span.setStatus({ 
      code: opentelemetry.SpanStatusCode.ERROR, 
      message: error.message 
    });
    
    res.status(500).json({ 
      error: 'Failed to process order',
      details: error.message 
    });
    span.end();
  }
});

app.get('/health', (req, res) => {
  res.json({ status: 'healthy', service: 'service-b' });
});

app.listen(port, () => {
  console.log(`Service B listening on port ${port}`);
});

process.on('SIGTERM', () => {
  sdk.shutdown()
    .then(() => console.log('Tracing terminated'))
    .catch((error) => console.log('Error terminating tracing', error))
    .finally(() => process.exit(0));
});
