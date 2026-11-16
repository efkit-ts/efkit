import { Model } from "@effex/schema";
import { Schema } from "effect";

export class GreetingResponse extends Model<GreetingResponse>("GreetingResponse")({
  message: Schema.String.annotate({ description: "Greeting message", examples: ["Hello, Ada!"] }),
}) {}
