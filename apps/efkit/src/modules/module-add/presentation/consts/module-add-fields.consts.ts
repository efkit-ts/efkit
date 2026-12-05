import { Optional, Switch } from "@efkit/cli";
import { Schema } from "effect";

export const moduleAddFields = {
  name: Schema.String,
  capability: Optional(Schema.String),
  adapter: Optional(Schema.String),
  "efkit-source": Optional(Schema.String),
  install: Switch,
  force: Switch,
  database: Optional(Schema.String),
  connection: Optional(Schema.String),
};
