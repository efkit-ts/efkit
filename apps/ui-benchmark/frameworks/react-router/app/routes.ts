import { index, layout, route, type RouteConfig } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  layout("routes/users-layout.tsx", [
    route("users", "routes/users.tsx"),
    route("users/:id", "routes/user.tsx"),
  ]),
  route("stream", "routes/stream.tsx"),
  route("action", "routes/action.tsx"),
  route("error", "routes/error.tsx"),
] satisfies RouteConfig;
