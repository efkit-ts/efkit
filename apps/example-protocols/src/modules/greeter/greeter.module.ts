import { Module, UseLayer, createToken } from "@effex/core";
import { UseMessaging } from "@effex/messaging";
import { socketio } from "@effex/messaging-socketio";
import { UseRpc } from "@effex/rpc";
import { soapServer } from "@effex/rpc-soap";
import { trpcServer } from "@effex/rpc-trpc";
import { Server as HttpServer } from "node:http";
import { Server as SocketIoServer } from "socket.io";
import { SoapHelloHandler } from "./presentation/handlers/soap-hello.handlers.js";
import { SocketHelloHandler } from "./presentation/handlers/socket-hello.handlers.js";
import { TrpcHelloHandler } from "./presentation/handlers/trpc-hello.handlers.js";

const trpcConnection = createToken<HttpServer>("trpc-http");
const soapConnection = createToken<HttpServer>("soap-http");
const socketConnection = createToken<SocketIoServer>("socketio");
const trpcPort = Number(process.env["TRPC_PORT"] ?? 3001);
const soapPort = Number(process.env["SOAP_PORT"] ?? 3002);
const socketPort = Number(process.env["SOCKETIO_PORT"] ?? 3003);
const wsdl = `<?xml version="1.0"?>
<definitions name="Greeter" targetNamespace="urn:greeter" xmlns="http://schemas.xmlsoap.org/wsdl/"
 xmlns:tns="urn:greeter" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/">
 <types><xsd:schema targetNamespace="urn:greeter">
  <xsd:element name="Hello"><xsd:complexType><xsd:sequence><xsd:element name="name" type="xsd:string"/></xsd:sequence></xsd:complexType></xsd:element>
  <xsd:element name="HelloResponse"><xsd:complexType><xsd:sequence><xsd:element name="greeting" type="xsd:string"/></xsd:sequence></xsd:complexType></xsd:element>
 </xsd:schema></types>
 <message name="HelloInput"><part name="parameters" element="tns:Hello"/></message>
 <message name="HelloOutput"><part name="parameters" element="tns:HelloResponse"/></message>
 <portType name="GreeterPortType"><operation name="Hello"><input message="tns:HelloInput"/><output message="tns:HelloOutput"/></operation></portType>
 <binding name="GreeterBinding" type="tns:GreeterPortType"><soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
  <operation name="Hello"><soap:operation soapAction="urn:greeter#Hello"/><input><soap:body use="literal"/></input><output><soap:body use="literal"/></output></operation>
 </binding>
 <service name="Greeter"><port name="GreeterPort" binding="tns:GreeterBinding"><soap:address location="http://127.0.0.1:${soapPort}/soap"/></port></service>
</definitions>`;

@Module()
@UseLayer(trpcConnection, new HttpServer())
@UseLayer(soapConnection, new HttpServer())
@UseLayer(socketConnection, new SocketIoServer())
@UseRpc({
  namespace: "greeter.trpc",
  server: trpcServer({ connection: trpcConnection, port: trpcPort }),
  handlers: [TrpcHelloHandler],
})
@UseRpc({
  namespace: "greeter.soap",
  server: soapServer({ connection: soapConnection, path: "/soap", wsdl, port: soapPort }),
  handlers: [SoapHelloHandler],
})
@UseMessaging({
  adapter: socketio({ connection: socketConnection, port: socketPort, events: ["hello"] }),
  handlers: [SocketHelloHandler],
})
export class GreeterModule {}
