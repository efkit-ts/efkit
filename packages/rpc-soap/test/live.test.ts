import type { EventContext } from "@effex/events";
import { createModuleApplication } from "@effex/app";
import { Module } from "@effex/core";
import { RpcModule, UseRpc } from "@effex/rpc";
import { Effect, Schema } from "effect";
import { Server } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { SoapOperation, soapServer } from "../src/index.js";

const wsdl = `<?xml version="1.0"?>
<definitions name="Greeter" targetNamespace="urn:greeter"
 xmlns="http://schemas.xmlsoap.org/wsdl/" xmlns:tns="urn:greeter"
 xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/">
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
 <service name="Greeter"><port name="GreeterPort" binding="tns:GreeterBinding"><soap:address location="http://127.0.0.1:8080/soap"/></port></service>
</definitions>`;

describe("live SOAP", () => {
  it("serves WSDL, document/literal SOAP envelopes and faults, then restores external listeners", async () => {
    const server = new Server();
    const previous = () => {};
    server.on("request", previous);
    @SoapOperation({
      service: "Greeter",
      port: "GreeterPort",
      operation: "Hello",
      input: Schema.Struct({ name: Schema.String }),
      output: Schema.Struct({ greeting: Schema.String }),
    })
    class Hello {
      handle(context: EventContext<unknown, { name: string }>) {
        if (context.payload!.name === "fail") {
          throw new Error("private failure");
        }
        return { greeting: `Hello ${context.payload!.name} & friends` };
      }
    }
    @Module()
    @UseRpc({
      namespace: "greeter",
      server: soapServer({ connection: server, path: "/soap", wsdl, port: 0 }),
      handlers: [Hello],
    })
    class Root {}
    const listen = vi.spyOn(server, "listen");
    expect(RpcModule.getSchemas(Root)[0]).toMatchObject({ protocol: "soap", wsdl });
    expect(listen).not.toHaveBeenCalled();
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* createModuleApplication(Root);
          const address = server.address();
          if (!address || typeof address === "string") {
            throw new Error("Expected TCP address");
          }
          const url = `http://127.0.0.1:${address.port}/soap`;
          yield* Effect.promise(async () => {
            expect(await (await fetch(`${url}?wsdl`)).text()).toContain("GreeterPortType");
            const call = (name: string) =>
              fetch(url, {
                method: "POST",
                headers: { "content-type": "text/xml", SOAPAction: '"urn:greeter#Hello"' },
                body: `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><Hello xmlns="urn:greeter"><name>${name}</name></Hello></soap:Body></soap:Envelope>`,
              });
            const response = await call("Ada");
            expect(response.status).toBe(200);
            expect(await response.text()).toContain("Hello Ada &amp; friends");
            const fault = await call("fail");
            expect(fault.status).toBe(500);
            const xml = await fault.text();
            expect(xml).toContain("Fault");
            expect(xml).not.toContain("private failure");
          });
        }),
      ),
    );
    expect(server.listening).toBe(false);
    expect(server.listeners("request")).toEqual([previous]);
  });
});
